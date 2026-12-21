import * as filesystem from "node:fs/promises";
import { mkdtemp, rm, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { hashPassword, hashPin, verifyPin } from "@waitron/identity";
import type { PreparedSetupAdmin } from "./cloud-sign-in.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { backupKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { BACKUP_ENV_FILE } from "@waitron/store";
import { parseEnvFile } from "./env-file.js";
import { ALL_MODULES } from "@waitron/composition";
import { createFirstSetupModuleHost } from "./module-operation-host.js";
import { mountSetup } from "./setup-api.js";
import { type SetupDeps } from "./setup-api-deps.js";
import { sendSmtpTestMessage } from "./smtp-test-message.js";
import { smtpRig, smtpTestTls } from "./testing/smtp-settings-fixture.js";
import { request, PASSWORD, MODULE } from "../test/first-fiscal.js";

import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { TEST_MIGRATIONS } from "@waitron/fiscal-verifactu/test/migrations.js";
import {
  withOperationAuthority,
  withPreparedModuleOperations,
  type ModuleClockSetRequest,
} from "@waitron/module";
import { AppError, decodeMasterKeyCode, encodeMasterKeyCode } from "@waitron/shared";
import { firstFiscalPublicDigest } from "./first-fiscal-delivery.js";
import { createFakeTimersHourClock, type HourTestClock } from "./testing/hour-test-clock.js";
const database = useVenueDb({ migrations: TEST_MIGRATIONS });
vi.mock("@waitron/fiscal-verifactu/src/hour-release.js", () => ({
  readHourRelease: () => ({ instantMs: Date.parse("2026-10-15T00:00:00Z") }),
}));
const internet = vi.hoisted(() => ({
  offline: false,
  offsetMs: 0,
  clock: undefined as unknown as HourTestClock,
}));
vi.mock("@waitron/fiscal-verifactu/src/hour-clock-time-service.js", () => ({
  observeTimeServiceHourClock: async () => {
    if (internet.offline) return { source: "internet", result: "unavailable", reason: "offline" };
    const wall = internet.clock.wall() + internet.offsetMs,
      monotonic = internet.clock.monotonic();
    return {
      source: "internet",
      result: "usable",
      instantMs: wall,
      uncertaintyMs: 500,
      wallStartedMs: wall,
      wallFinishedMs: wall,
      monotonicStartedMs: monotonic,
      monotonicFinishedMs: monotonic,
    };
  },
}));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  vi.setSystemTime(new Date("2026-10-16T11:40:00Z"));
  internet.clock = createFakeTimersHourClock();
});
vi.mock("node:fs/promises", { spy: true });
const dirs: string[] = [];
afterEach(async () => {
  internet.offline = false;
  internet.offsetMs = 0;
  vi.restoreAllMocks();
  vi.useRealTimers();
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});
async function fixture(
  sendEmailTest?: SetupDeps["sendEmailTest"],
  { claimOnMount = true, ...extra }: Partial<SetupDeps> & { claimOnMount?: boolean } = {},
  grantClock?: () => number,
  staffLanguage?: unknown,
  setBoxClock?: Parameters<typeof createFirstSetupModuleHost>[0]["setBoxClock"],
) {
  const root = await mkdtemp(join(tmpdir(), "first-route-"));
  dirs.push(root);
  const stateDir = join(root, "state"),
    venueDir = join(root, "venue");
  const host = createFirstSetupModuleHost({
    environment: {},
    stateDir,
    venueDir,
    modules: ALL_MODULES,
    database: () => database.db,
    grantClock,
    setBoxClock,
  });
  const app = new Hono();
  mountSetup(
    app,
    {
      environment: "production",
      sendEmailTest,
      ...extra,
      firstFiscal: host,
      firstSetup: {
        coordinator: host.coordinator,
        assertOtherAllowed: async () => {
          const { assertOtherSetupAllowed } = await import("@waitron/provisioning");
          assertOtherSetupAllowed(await host.store.read());
        },
      },
    },
    () => {},
  );
  const post = (path: string, body: unknown, headers: Record<string, string> = {}, env?: unknown) =>
    app.request(
      path,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      },
      env,
    );
  const claimed = claimOnMount
    ? await post("/setup-api/first-setup/claim", {
        venue: staffLanguage === undefined ? request : { ...request, staffLanguage },
      })
    : new Response(null, { status: 204 });
  const claim = claimed.status === 200 ? await claimed.json() : {};
  const headers = (state = claim.state, capability = claim.capability) => ({
    "X-Waitron-Setup-Owner": capability,
    "X-Waitron-Setup-Attempt": state.attemptId,
    "X-Waitron-Setup-Revision": String(state.revision),
    "X-Waitron-Setup-Generation": String(state.ownerGeneration),
  });
  const compareClocks = async () => {
    const challenge = await post(
      "/setup-api/first-setup/preparation",
      { module: MODULE, proposal: { action: "clock-challenge" } },
      headers(),
    );
    expect(challenge.status).toBe(200);
    const sample = await challenge.json();
    const comparison = await post(
      "/setup-api/first-setup/preparation",
      {
        module: MODULE,
        proposal: {
          action: "compare-clocks",
          browser: { challengeId: sample.preparation.id, instantMs: internet.clock.wall() },
        },
      },
      headers(),
    );
    expect(comparison.status).toBe(200);
    return ((await comparison.json()) as { preparation: { id: string } }).preparation.id;
  };
  let comparisonId = claimed.status === 200 ? await compareClocks() : "";
  const reconfirm = async () => {
    const token = await post(
      "/setup-api/first-setup/reconfirm",
      { password: PASSWORD, purpose: "block-use" },
      headers(),
    );
    expect(token.status).toBe(200);
    return ((await token.json()) as { reconfirmation: string }).reconfirmation;
  };
  const candidates = (reconfirmation: string, id = comparisonId) =>
    post(
      "/setup-api/first-setup/candidates",
      { module: MODULE, proposal: { comparisonId: id }, reconfirmation },
      headers(),
    );
  /**
   * Records the setup's settle wait with a fresh grant, moves the clock past it, and returns a
   * fresh comparison and the grant, which the wait did not spend.
   */
  const settle = async () => {
    const reconfirmation = await reconfirm();
    const waiting = await candidates(reconfirmation);
    const { preparation } = (await waiting.json()) as {
      preparation: { status: string; targetMs: number };
    };
    expect(preparation.status).toBe("waiting");
    internet.clock.set(preparation.targetMs + 1);
    comparisonId = await compareClocks();
    return { comparisonId, reconfirmation };
  };
  return {
    root,
    host,
    app,
    post,
    claim,
    claimed,
    headers,
    stateDir,
    settle,
    reconfirm,
    candidates,
    compareClocks,
    get comparisonId() {
      return comparisonId;
    },
    set comparisonId(id: string) {
      comparisonId = id;
    },
  };
}
async function recoveryDocument(
  f: Awaited<ReturnType<typeof fixture>>,
  state: { nodeId: string; administratorId: string },
  input: { allocation: { installationIdentity: string } },
) {
  const token = await f.post(
    "/setup-api/first-setup/reconfirm",
    { password: PASSWORD, purpose: "block-use" },
    f.headers(state),
  );
  expect(token.status).toBe(200);
  const response = await f.post(
    "/setup-api/first-setup/node-key",
    await token.json(),
    f.headers(state),
  );
  expect(response.status).toBe(200);
  const staged = await response.json();
  const statement = {
    kind: "waitron-recovery-document",
    version: 1,
    scope: { taxpayerNif: request.taxId, softwareId: "W1", environment: "production" },
    taxpayerName: request.legalName,
    venueName: request.name,
    createdAt: new Date().toISOString(),
    nodeKey: { nodeId: staged.stage.nodeId, name: staged.stage.name },
  };
  return {
    statement,
    reference: {
      module: MODULE,
      stageId: staged.stage.stageId,
      inputDigest: firstFiscalPublicDigest(input),
      bindingDigest: firstFiscalPublicDigest(statement),
      documentDigest: firstFiscalPublicDigest({ syntheticPdf: true, statement }),
    },
  };
}
it.each(["en", "es"])(
  "accepts explicit %s working language in the Live setup claim",
  async (staffLanguage) => {
    const f = await fixture(undefined, {}, undefined, staffLanguage);
    expect(f.claimed.status).toBe(200);
    expect((await f.host.store.read())?.frozen.request.staffLanguage).toBe(staffLanguage);
  },
);

it.each([null, "en-GB", "fr", ["en"]])(
  "refuses invalid Live setup working language %j",
  async (staffLanguage) => {
    const f = await fixture(undefined, {}, undefined, staffLanguage);
    expect(f.claimed.status).toBe(400);
    expect(await f.claimed.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "staffLanguage" } },
    });
    expect(await f.host.store.read()).toBeNull();
  },
);

it.each([false, true])(
  "claims development Live and clears the checked administrator (replacement credentials: %s)",
  async (replace) => {
    let saved: PreparedSetupAdmin | undefined = {
      displayName: request.admin.displayName,
      email: request.admin.email,
      firstNames: null,
      lastNames: null,
      passwordHash: hashPassword(PASSWORD),
      pinHash: hashPin(request.admin.pin),
    };
    const origin = "https://box.test";
    const tab = randomUUID();
    const session = randomBytes(32).toString("base64url");
    const f = await fixture(undefined, {
      claimOnMount: false,
      environment: "preproduction",
      devMode: true,
      cloudSignIn: {
        origin,
        connection: {
          setupSignInAvailable: async () => true,
          setupAddressLookup: async () => ({ available: false }),
          setupStaffEmailStatus: async () => ({ status: "unavailable" }),
          startSignIn: async () => ({}),
          returnSignIn: async () => {},
          publishSetupSignIn: async () => {},
          readSetupAdmin: async (binding) => {
            expect(binding).toEqual({ kind: "setup", tab, session });
            return saved!;
          },
          clearSetupAdmin: async () => {
            saved = undefined;
          },
        },
      },
    });
    const socket = new TLSSocket(new Socket());
    try {
      const password = replace ? "Replacement password" : PASSWORD;
      const pin = replace ? "7469" : request.admin.pin;
      const claim = await f.post(
        origin + "/setup-api/first-setup/claim",
        {
          venue: {
            ...request,
            admin: { ...request.admin, password: replace ? password : "", pin: replace ? pin : "" },
          },
        },
        {
          origin,
          cookie: "__Host-waitron-setup-cloud=" + session,
          "X-Waitron-Setup-Cloud-Tab": tab,
        },
        { incoming: { socket } },
      );
      expect(claim.status).toBe(200);
      const { state, capability } = await claim.json();
      expect(state.environment).toBe("preproduction");
      const frozen = (await f.host.store.read())!.frozen.request.admin;
      expect(await verifyPin(pin, frozen.pinHash)).toBe(true);
      const confirmed = await f.post(
        "/setup-api/first-setup/reconfirm",
        { password, purpose: "block-use" },
        f.headers(state, capability),
      );
      expect(confirmed.status).toBe(200);
      expect(saved).toBeUndefined();
    } finally {
      socket.destroy();
    }
  },
);

it("claims only the validated wizard identity and conceals all owner state from a stranger", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  expect(f.claim.state.status).toBe("claimed");
  const status = await f.app.request("/setup-api/first-setup/status");
  expect(await status.json()).toEqual({ claimed: true });
  const owner = await f.app.request("/setup-api/first-setup/status", { headers: f.headers() });
  expect(await owner.json()).toEqual({ claimed: true, state: f.claim.state });
  const disk = await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8");
  expect(disk).not.toContain(PASSWORD);
  expect(disk).not.toContain(f.claim.capability);
});
it("lets only the current owner correct a claimed venue without replacing the attempt", async () => {
  const f = await fixture();
  const before = (await f.host.store.read())!;
  const route = "/setup-api/first-setup/claim";
  const venue = {
    ...request,
    legalName: "Corrected Ltd",
    admin: { ...request.admin, password: "", pin: "" },
  };
  const stranger = await f.post(
    route,
    { venue },
    f.headers(f.claim.state, randomBytes(32).toString("base64url")),
  );
  expect((await stranger.json()).error.code).toBe("setup.owner_required");
  const invalid = await f.post(route, { venue: { ...venue, taxId: "invalid" } }, f.headers());
  expect(invalid.status).toBe(400);
  const updated = await f.post(route, { venue }, f.headers());
  expect(updated.status).toBe(200);
  const result = await updated.json();
  expect(result).toEqual({
    ...f.claim,
    state: {
      ...f.claim.state,
      revision: before.revision + 1,
      venue: { ...f.claim.state.venue, legalName: venue.legalName },
    },
  });
  const stale = await f.post(route, { venue: request }, f.headers());
  expect((await stale.json()).error.code).toBe("setup.owner_required");
  const after = (await f.host.store.read())!;
  expect(after.frozen).toEqual({
    ...before.frozen,
    request: { ...before.frozen.request, legalName: venue.legalName },
  });
  const changed = await f.post(
    route,
    { venue: { ...venue, admin: { ...venue.admin, pin: "7469", password: "Changed password" } } },
    f.headers(result.state),
  );
  expect(changed.status).toBe(200);
  expect(await verifyPin("7469", (await f.host.store.read())!.frozen.request.admin.pinHash)).toBe(
    true,
  );
  const proof = await f.post(
    "/setup-api/first-setup/reconfirm",
    { password: "Changed password", purpose: "block-use" },
    f.headers((await changed.json()).state),
  );
  expect(proof.status).toBe(200);
});
it("never counts a browser on the box itself as the second clock", async () => {
  internet.offline = true;
  const loopback = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
  const compare = async (f: Awaited<ReturnType<typeof fixture>>) => {
    const challenge = await f.post(
      "/setup-api/first-setup/preparation",
      { module: MODULE, proposal: { action: "clock-challenge" } },
      f.headers(),
      loopback,
    );
    const response = await f.post(
      "/setup-api/first-setup/preparation",
      {
        module: MODULE,
        proposal: {
          action: "compare-clocks",
          browser: {
            challengeId: (await challenge.json()).preparation.id,
            instantMs: Date.now(),
          },
        },
      },
      f.headers(),
      loopback,
    );
    expect(response.status).toBe(200);
    return (await response.json()).preparation.clock as {
      secondClock: boolean;
      unavailable: unknown[];
    };
  };
  const box = await compare(await fixture());
  expect(box.secondClock).toBe(false);
  expect(box.unavailable).toContainEqual(
    expect.objectContaining({ source: "browser", reason: "same_machine" }),
  );
  expect(
    (await compare(await fixture(undefined, { requestFromBox: () => false }))).secondClock,
  ).toBe(true);
});
it("sets the box's clock from this device only under the setup owner's pass, naming the administrator", async () => {
  internet.offline = true;
  const people: unknown[] = [];
  const setBoxClock = vi.fn(
    async (
      _request: ModuleClockSetRequest,
      person: () => Promise<{ id: string; name: string }>,
    ) => {
      people.push(await person());
      return { status: "set" as const };
    },
  );
  const f = await fixture(
    undefined,
    { requestFromBox: () => false },
    undefined,
    undefined,
    setBoxClock,
  );
  const setClock = async (headers: Record<string, string>) => {
    const challenge = await f.post(
      "/setup-api/first-setup/preparation",
      { module: MODULE, proposal: { action: "clock-challenge" } },
      f.headers(),
    );
    return f.post(
      "/setup-api/first-setup/preparation",
      {
        module: MODULE,
        proposal: {
          action: "set-clock",
          browser: {
            challengeId: (await challenge.json()).preparation.id,
            instantMs: internet.clock.wall() + 3_600_000,
          },
        },
      },
      headers,
    );
  };
  const comparedWithoutPass = await f.post(
    "/setup-api/first-setup/preparation",
    { module: MODULE, proposal: { action: "compare-clocks", browser: null } },
    {},
  );
  const withoutPass = await setClock({});
  expect(withoutPass.status).toBe(comparedWithoutPass.status);
  expect(await withoutPass.json()).toEqual(await comparedWithoutPass.json());
  const wrongPass = await setClock({ ...f.headers(), "X-Waitron-Setup-Owner": "not-the-pass" });
  expect(wrongPass.status).toBe(403);
  expect((await wrongPass.json()).error.code).toBe("setup.owner_required");
  expect(setBoxClock).not.toHaveBeenCalled();

  const answered = await setClock(f.headers());
  expect(answered.status).toBe(200);
  expect((await answered.json()).preparation).toEqual({ status: "set" });
  expect(setBoxClock).toHaveBeenCalledTimes(1);
  expect(setBoxClock.mock.calls[0]![0]).toMatchObject({ agreesWithinMs: 30_000 });
  expect(people).toEqual([{ id: f.claim.state.administratorId, name: "Elena" }]);
});
it("durably selects one hour before export and preserves its IDs after outside use becomes possible", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const { comparisonId, reconfirmation } = await f.settle();
  const candidates = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation },
    f.headers(),
  );
  expect(candidates.status).toBe(200);
  const { state } = await candidates.json();
  expect(state.status).toBe("consumption-intent");
  const locked = await f.post("/setup-api/first-setup/claim", { venue: request }, f.headers(state));
  expect((await locked.json()).error.code).toBe("setup.attempt_conflict");
  const exported = await f.app.request("/setup-api/first-setup/request", {
    headers: f.headers(state),
  });
  expect(exported.status).toBe(200);
  const value = await exported.json();
  expect(value.modules).toHaveLength(1);
  expect(value.modules[0].request.input.approval.targetNodeId).toBe(f.claim.state.nodeId);
  expect(value.modules[0].request.input.approval.operatorId).toBe(f.claim.state.administratorId);
  expect([value.modules[0].request.input.allocation.installationIdentity]).toEqual(["0CNNY"]);
  expect(JSON.stringify(value)).not.toContain("passwordHash");
  expect(JSON.stringify(value)).not.toContain("pinHash");
  const edited = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation },
    f.headers(state),
  );
  expect(edited.status).toBe(409);
  const abandoned = await f.post("/setup-api/first-setup/abandon", {}, f.headers(state));
  expect(abandoned.status).toBe(200);
  const later = await f.post("/setup-api/first-setup/claim", {
    venue: request,
  });
  expect(later.status).toBe(409);
  expect((await later.json()).error.code).toBe("setup.attempt_uncertain");
});
it.each([
  null,
  [],
  { venue: request, privateKey: "SECRET-SENTINEL" },
  { venue: { ...request, admin: { ...request.admin, password: [] } } },
])("refuses malformed claims without echoing secrets: %j", async (body) => {
  const f = await fixture();
  const result = await f.post("/setup-api/first-setup/claim", body);
  expect(result.status).toBe(400);
  expect(await result.text()).not.toContain("SECRET-SENTINEL");
});
it.each([
  ["blank", "   "],
  ["without a postcode", "Mayor 1, Madrid"],
  ["the box's own floor and door alone", "2º 1ª"],
  ["with a postcode outside its province", "Mayor 1, 08010 Madrid, Madrid"],
])(
  "refuses a claim whose registered address is %s before saving an assignment",
  async (_label, taxpayerDomicile) => {
    const f = await fixture();
    expect(f.claimed.status).toBe(200);
    await f.post("/setup-api/first-setup/abandon", {}, f.headers());
    const refused = await f.post("/setup-api/first-setup/claim", {
      venue: { ...request, taxpayerDomicile },
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field: "taxpayerDomicile" } },
    });
    expect((await f.host.store.read())?.status).toBe("abandoned");
  },
);
it.each(["seriesCode", "fullCorrectiveSeriesCode"] as const)(
  "refuses a claim whose %s the regime refuses before saving a setup record",
  async (field) => {
    const f = await fixture(undefined, { claimOnMount: false });
    const refused = await f.post("/setup-api/first-setup/claim", {
      venue: { ...request, [field]: "BAD CODE" },
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: { code: "setup.request_invalid", params: { field } },
    });
    expect(await f.host.store.read()).toBeNull();
    const accepted = await f.post("/setup-api/first-setup/claim", { venue: request });
    expect(accepted.status).toBe(200);
    expect((await f.host.store.read())?.status).toBe("claimed");
  },
);
it("answers a staged configuration the claim cannot read with 422 setup.configuration_unreadable", async () => {
  const f = await fixture();
  vi.spyOn(f.host.owner, "claimFirstSetup").mockRejectedValue(
    new AppError("setup.configuration_unreadable", {}),
  );
  const refused = await f.post("/setup-api/first-setup/claim", {
    venue: request,
    configurationImport: true,
  });
  expect({ status: refused.status, body: await refused.json() }).toEqual({
    status: 422,
    body: { error: { code: "setup.configuration_unreadable", params: {} } },
  });
});
it("refuses a claim that still sends the retired client nonce, without changing the record", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  expect((await f.post("/setup-api/first-setup/abandon", {}, f.headers())).status).toBe(200);
  const before = await f.host.store.read();
  const refused = await f.post("/setup-api/first-setup/claim", {
    clientClaimNonce: randomBytes(32).toString("base64url"),
    venue: request,
  });
  expect(refused.status).toBe(400);
  expect((await refused.json()).error.code).toBe("setup.request_invalid");
  expect(await f.host.store.read()).toEqual(before);
});
it("rejects over-limit streaming bodies before any claim or import side effect", async () => {
  const f = await fixture();
  const result = await f.app.request("/setup-api/first-setup/input", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: '{"input":"' + "X".repeat(131073) + '"}',
  });
  expect(result.status).toBe(400);
  expect((await f.host.store.read())?.revision).toBe(1);
});

it("the node-key reply names the master key and carries no box key, on a repeat too", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const { comparisonId, reconfirmation } = await f.settle();
  const candidates = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation },
    f.headers(),
  );
  const { state } = await candidates.json();
  const stageKey = async () => {
    const token = await f.post(
      "/setup-api/first-setup/reconfirm",
      { password: PASSWORD, purpose: "block-use" },
      f.headers(state),
    );
    return f.post("/setup-api/first-setup/node-key", await token.json(), f.headers(state));
  };
  const response = await stageKey();
  expect(response.status).toBe(200);
  const staged = await response.json();
  expect(Object.keys(staged).sort()).toEqual(["masterKey", "masterKeyName", "stage"]);
  expect(staged.stage).toEqual({
    stageId: expect.any(String),
    nodeId: state.nodeId,
    name: staged.masterKeyName,
  });
  expect(staged.masterKey).toBe(encodeMasterKeyCode(decodeMasterKeyCode(staged.masterKey)));
  expect(staged.masterKeyName).toMatch(/^\d{4}-\d\d-\d\d · [2-9A-HJKMNP-Z]{4}$/);
  expect(await (await stageKey()).json()).toEqual(staged);
});

it("Live setup writes backup key 1 from the master key it shows, with N = 1 and its id; a reissue replaces it", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const { comparisonId, reconfirmation } = await f.settle();
  const candidates = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation },
    f.headers(),
  );
  const { state } = await candidates.json();
  const token = async (purpose: string) =>
    (
      await f.post(
        "/setup-api/first-setup/reconfirm",
        { password: PASSWORD, purpose },
        f.headers(state),
      )
    ).json();
  const held = async () => parseEnvFile(await readFile(join(f.stateDir, BACKUP_ENV_FILE), "utf8"));
  const keyOne = (shown: { masterKey: string; masterKeyName: string }) => {
    const bytes = decodeMasterKeyCode(shown.masterKey);
    return {
      WAITRON_BACKUP_RECOVERY_KEY: backupKey(bytes, 1).toString("base64url"),
      WAITRON_BACKUP_KEY_NUMBER: "1",
      WAITRON_BACKUP_MASTER_KEY_ID: masterKeyId(sealingPublicKey(bytes)).toString("hex"),
      WAITRON_BACKUP_MASTER_KEY_DAY: shown.masterKeyName.slice(0, 10),
    };
  };
  const staged = await (
    await f.post("/setup-api/first-setup/node-key", await token("block-use"), f.headers(state))
  ).json();
  expect(await held()).toEqual(keyOne(staged));
  expect((await stat(join(f.stateDir, BACKUP_ENV_FILE))).mode & 0o777).toBe(0o600);
  const again = await (
    await f.post("/setup-api/first-setup/node-key", await token("block-use"), f.headers(state))
  ).json();
  expect(again.masterKey).toBe(staged.masterKey);
  expect(await held()).toEqual(keyOne(staged));
  const socket = new TLSSocket(new Socket());
  try {
    const reissued = await f.post(
      "/setup-api/first-setup/node-key-reissue",
      { password: PASSWORD },
      f.headers(state),
      { incoming: { socket } },
    );
    expect(reissued.status).toBe(200);
    const reissuedKey = await reissued.json();
    expect(reissuedKey.masterKey).not.toBe(staged.masterKey);
    expect(await held()).toEqual(keyOne(reissuedKey));
  } finally {
    socket.destroy();
  }
});

it("imports only the frozen hour and demands a freshly confirmed kept recovery document", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const { comparisonId, reconfirmation } = await f.settle();
  const candidates = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation },
    f.headers(),
  );
  let { state } = await candidates.json();
  const exported = await f.app.request("/setup-api/first-setup/request", {
    headers: f.headers(state),
  });
  const publicRequest = (await exported.json()).modules[0].request;
  const signed = { input: publicRequest.input };
  for (const input of [
    { ...signed.input, validated: true },
    {
      ...signed.input,
      allocation: { ...signed.input.allocation, installationIdentity: "0CNPG" },
    },
    { ...signed.input, approval: { ...signed.input.approval, operatorId: "other" } },
  ]) {
    const rejected = await f.post(
      "/setup-api/first-setup/input",
      { module: MODULE, input },
      f.headers(state),
    );
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error.code).toBe(
      Object.hasOwn(input, "validated") ? "setup.request_invalid" : "sif.allocation_invalid",
    );
  }
  const imported = await f.post(
    "/setup-api/first-setup/input",
    { module: MODULE, input: signed.input },
    f.headers(state),
  );
  expect(imported.status).toBe(200);
  state = (await imported.json()).state;
  const recovery = await recoveryDocument(f, state, signed.input);
  const token = await f.post(
    "/setup-api/first-setup/reconfirm",
    { password: PASSWORD, purpose: "activation" },
    f.headers(state),
  );
  const missing = await f.post(
    "/setup-api/first-setup/recovery-document-kept",
    { ...recovery.reference, kept: true, ...(await token.json()) },
    f.headers(state),
  );
  expect(missing.status).toBe(503);
  expect((await missing.json()).error.code).toBe("setup.not_ready");
  const registered = await f.post(
    "/setup-api/first-setup/recovery-document",
    { ...recovery.reference, statement: recovery.statement },
    f.headers(state),
  );
  expect(registered.status).toBe(200);
  const fresh = await f.post(
    "/setup-api/first-setup/reconfirm",
    { password: PASSWORD, purpose: "activation" },
    f.headers(state),
  );
  const confirmed = await f.post(
    "/setup-api/first-setup/recovery-document-kept",
    { ...recovery.reference, kept: true, ...(await fresh.json()) },
    f.headers(state),
  );
  expect(confirmed.status).toBe(200);
  const owner = { ...state, capability: f.claim.capability };
  const binding = {
    module: MODULE,
    action: "setup",
    eventId: signed.input.approval.eventId,
    sourceId: signed.input.approval.sourceId,
    targetNodeId: state.nodeId,
  };
  const prepare = () =>
    f.host.coordinator.run(async (hold) => {
      await f.host.recoveryDelivery.consume(owner, MODULE, hold);
      return withOperationAuthority(binding, state.administratorId, (authority) =>
        withPreparedModuleOperations(
          f.host.modules,
          new Map([[MODULE, { binding, authority, input: signed.input }]]),
          state.nodeId,
          "setup",
          async (prepared) => prepared.has(MODULE),
        ),
      );
    });
  await expect(prepare()).resolves.toBe(true);
  await expect(prepare()).rejects.toMatchObject({ code: "setup.not_ready" });
});

it.each(["legalName", "password", "country"])(
  "refuses an overlong claim %s before saving an assignment",
  async (field) => {
    const f = await fixture();
    expect(f.claimed.status).toBe(200);
    await f.post("/setup-api/first-setup/abandon", {}, f.headers());
    const venue = structuredClone(request);
    if (field === "password") venue.admin.password = "x".repeat(1025);
    else venue[field as "legalName" | "country"] = "x".repeat(257);
    const res = await f.post("/setup-api/first-setup/claim", {
      venue,
    });
    expect(res.status).toBe(400);
    expect((await f.host.store.read())?.status).toBe("abandoned");
  },
);
it.each(["name", "city", "addressLine1", "addressLine2"] as const)(
  "bounds the flat claim %s by UTF-8 bytes before saving an assignment",
  async (field) => {
    const f = await fixture();
    expect(f.claimed.status).toBe(200);
    const abandoned = await f.post("/setup-api/first-setup/abandon", {}, f.headers());
    expect(abandoned.status).toBe(200);
    const before = await f.host.store.read();
    const venue = { ...structuredClone(request), [field]: "é".repeat(129) };
    const refused = await f.post("/setup-api/first-setup/claim", {
      venue,
    });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toMatchObject({ code: "setup.request_invalid" });
    expect(await f.host.store.read()).toEqual(before);
    const acceptedVenue = { ...venue, [field]: "é".repeat(128) };
    const accepted = await f.post("/setup-api/first-setup/claim", {
      venue: acceptedVenue,
    });
    expect(accepted.status).toBe(200);
    expect((await f.host.store.read())?.frozen.request[field]).toBe("é".repeat(128));
  },
);

it("rejects a missing reconfirmation and an invalid answer before any outside-use state", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const invalid = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { answer: "invalid" }, reconfirmation: "x" },
    f.headers(),
  );
  expect(invalid.status).toBe(400);
  expect((await f.host.store.read())?.consumptionIntent).toBe(false);
  const { comparisonId } = await f.settle();
  const missing = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation: "x" },
    f.headers(),
  );
  expect(missing.status).toBe(403);
  expect(
    (await f.host.store.read())?.frozen.modules.find((m) => m.module === MODULE)?.request,
  ).toBeNull();
});

it("returns the locked public venue and selected module versions only to its owner", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const response = await f.app.request("/setup-api/first-setup/status", { headers: f.headers() });
  const owner = await response.json();
  expect(owner.state).toHaveProperty("venue");
  expect(owner.state.venue.admin.email).toBe("elena@example.test");
  expect(owner.state.venue.taxId).toBe("50000000R");
  expect(owner.state.modules.some((module: { module: string }) => module.module === MODULE)).toBe(
    true,
  );
  for (const field of ["passwordHash", "pinHash", "password", "pin", "ownerVerifier"])
    expect(owner.state.venue.admin).not.toHaveProperty(field);
  expect(JSON.stringify(owner)).not.toContain(PASSWORD);
  const stranger = await f.app.request("/setup-api/first-setup/status");
  expect(await stranger.json()).toEqual({ claimed: true });
});
it("refuses same-generation stale revisions and forged capabilities before abandonment", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const { comparisonId, reconfirmation } = await f.settle();
  const chosen = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId }, reconfirmation },
    f.headers(),
  );
  expect(chosen.status).toBe(200);
  const { state } = await chosen.json();
  for (const headers of [f.headers(), f.headers(state, randomBytes(32).toString("base64url"))]) {
    const rejected = await f.post("/setup-api/first-setup/abandon", {}, headers);
    expect(rejected.status).toBe(403);
    expect((await rejected.json()).error.code).toBe("setup.owner_required");
  }
  expect((await f.host.store.read())?.status).toBe("consumption-intent");
});

it.each(["input", "document"])(
  "retains the assignment after a %s persistence refusal and accepts only the same public retry",
  async (point) => {
    const f = await fixture();
    expect(f.claimed.status).toBe(200);
    const { comparisonId, reconfirmation } = await f.settle();
    const chosen = await f.post(
      "/setup-api/first-setup/candidates",
      { module: MODULE, proposal: { comparisonId }, reconfirmation },
      f.headers(),
    );
    expect(chosen.status).toBe(200);
    let { state } = await chosen.json();
    const exported = await f.app.request("/setup-api/first-setup/request", {
      headers: f.headers(state),
    });
    const signed = { input: (await exported.json()).modules[0].request.input };
    const importInput = () =>
      f.post(
        "/setup-api/first-setup/input",
        { module: MODULE, input: signed.input },
        f.headers(state),
      );
    if (point === "document") {
      const imported = await importInput();
      expect(imported.status).toBe(200);
      state = (await imported.json()).state;
    }
    const recovery =
      point === "document" ? await recoveryDocument(f, state, signed.input) : undefined;
    const before = await f.host.store.read();
    const fileIo = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
    let injected = false;
    vi.spyOn(filesystem, "rename").mockImplementation(async (from, to) => {
      if (!injected && String(to).endsWith("/flows/setup/record.json")) {
        injected = true;
        throw new Error("synthetic persistence refusal");
      }
      return fileIo.rename(from, to);
    });
    const register = () =>
      f.post(
        "/setup-api/first-setup/recovery-document",
        { ...recovery!.reference, statement: recovery!.statement },
        f.headers(state),
      );
    const failed = point === "input" ? await importInput() : await register();
    expect(failed.status).toBe(409);
    expect(injected).toBe(true);
    expect(await f.host.store.read()).toEqual(before);
    const retry = point === "input" ? await importInput() : await register();
    expect(retry.status).toBe(200);
    expect((await f.host.store.read())?.frozen).toEqual(before?.frozen);
    expect((await f.host.store.read())?.consumptionIntent).toBe(true);
  },
);
it("refuses changed operator module selection before any outside-use export while still allowing abandonment", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const changed = createFirstSetupModuleHost({
    environment: {},
    stateDir: f.stateDir,
    venueDir: join(f.root, "venue"),
    modules: ALL_MODULES,
    moduleConfig: () => ({ overrides: new Map([["bookings", false]]) }),
  });
  const app = new Hono();
  mountSetup(app, { environment: "production", firstFiscal: changed }, () => {});
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...f.headers() },
      body: JSON.stringify(body),
    });
  const reconfirm = await post("/setup-api/first-setup/reconfirm", {
    password: PASSWORD,
    purpose: "block-use",
  });
  expect(reconfirm.status).toBe(200);
  const rejected = await post("/setup-api/first-setup/candidates", {
    module: MODULE,
    proposal: { comparisonId: "unused" },
    ...(await reconfirm.json()),
  });
  expect(rejected.status).toBe(409);
  expect((await f.host.store.read())?.consumptionIntent).toBe(false);
  const abandon = await post("/setup-api/first-setup/abandon", {});
  expect(abandon.status).toBe(200);
  expect((await f.host.store.read())?.status).toBe("abandoned");
});
it("refuses owned Provision over a plain connection before activation", async () => {
  const f = await fixture();
  const response = await f.post("/setup-api/provision", { mode: "live" }, f.headers());
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("setup.connection_insecure");
  expect((await f.host.store.read())?.revision).toBe(1);
});

const foreignOrigins: Record<string, string>[] = [
  { Origin: "https://elsewhere.example" },
  { Origin: "null" },
  { "Sec-Fetch-Site": "cross-site" },
  { "Sec-Fetch-Site": "same-site" },
];
it.each(foreignOrigins)("refuses cross-origin owner requests: %j", async (foreign) => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  for (const path of ["/setup-api/first-setup/reconfirm", "/setup-api/provision"]) {
    const response = await f.post(
      path,
      { password: PASSWORD, purpose: "block-use" },
      { ...f.headers(), ...foreign },
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("setup.owner_required");
  }
  expect((await f.host.store.read())?.revision).toBe(1);
});
it("refuses non-JSON owner POSTs and accepts the same-origin JSON control", async () => {
  const f = await fixture();
  expect(f.claimed.status).toBe(200);
  const body = { password: PASSWORD, purpose: "block-use" };
  const refused = await f.post("/setup-api/first-setup/reconfirm", body, {
    ...f.headers(),
    "Content-Type": "text/plain",
  });
  expect(refused.status).toBe(400);
  const allowed = await f.post("/setup-api/first-setup/reconfirm", body, {
    ...f.headers(),
    Origin: "http://localhost",
    "Sec-Fetch-Site": "same-origin",
  });
  expect(allowed.status).toBe(200);
});

it.each([
  { configurationImport: null },
  { configurationImport: "true" },
  { newTaxpayer: null },
  { newTaxpayer: 1 },
  { newTaxpayer: true },
  { configurationImport: false, newTaxpayer: true },
])(
  "refuses malformed claim import selection %j before changing the claimed event",
  async (intent) => {
    const f = await fixture();
    const before = await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8");
    const response = await f.post("/setup-api/first-setup/claim", {
      venue: request,
      ...intent,
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("setup.request_invalid");
    expect(await readFile(join(f.stateDir, "flows/setup/record.json"), "utf8")).toBe(before);
  },
);

it("keeps email testing inside the claimed owner and uses its frozen administrator recipient", async () => {
  const sent: string[] = [];
  const f = await fixture(async (_settings, recipient) => {
    sent.push(recipient);
    return { accepted: true };
  });
  const email = {
    server: "smtp.example.test",
    port: 465,
    encryption: "tls",
    from: "owner@example.test",
    user: "owner",
    password: "mail-password",
  };
  const response = await f.post("/setup-api/email-test", { email }, f.headers());
  expect({ status: response.status, body: await response.json() }).toEqual({
    status: 200,
    body: { accepted: true },
  });
  expect(sent).toEqual([request.admin.email]);
  for (const headers of [{}, { ...f.headers(), "X-Waitron-Setup-Revision": "999" }]) {
    const refused = await f.post("/setup-api/email-test", { email }, headers);
    expect({ status: refused.status, body: await refused.json() }).toMatchObject({
      status: Object.keys(headers).length ? 403 : 409,
      body: {
        error: {
          code: Object.keys(headers).length ? "setup.owner_required" : "setup.attempt_conflict",
        },
      },
    });
  }
  for (const body of [
    { email, venue: { admin: { email: "other@example.test" } } },
    { email, recipient: "other@example.test" },
    { email: null },
  ]) {
    const refused = await f.post("/setup-api/email-test", body, f.headers());
    expect({ status: refused.status, body: await refused.json() }).toMatchObject({
      status: 400,
      body: { error: { code: "setup.request_invalid" } },
    });
  }
  expect(sent).toEqual([request.admin.email]);
});

type Preparation = { preparation: { status: string; targetMs: number } };
const ledger = (f: Awaited<ReturnType<typeof fixture>>) =>
  join(f.stateDir, "module-records/fiscal-verifactu.json");

it("waits on the box for internet time and selects with the same browser's hold alone", async () => {
  internet.offline = true;
  const f = await fixture(undefined, { requestFromBox: () => true });
  const select = (headers = f.headers()) =>
    f.post(
      "/setup-api/first-setup/candidates",
      { module: MODULE, proposal: { comparisonId: f.comparisonId, confirmed: true } },
      headers,
    );
  expect((await (await select()).json()).error).toMatchObject({
    code: "sif.allocation_invalid",
    params: { reason: "second_clock_missing" },
  });
  internet.offline = false;
  f.comparisonId = await f.compareClocks();
  expect((await select({ ...f.headers(), "X-Waitron-Setup-Owner": "x".repeat(43) })).status).toBe(
    403,
  );
  const waiting = await select();
  expect(waiting.status).toBe(200);
  const { preparation } = (await waiting.json()) as Preparation;
  expect(preparation.status).toBe("waiting");
  internet.clock.set(preparation.targetMs + 1);
  f.comparisonId = await f.compareClocks();
  expect((await (await select()).json()).state.status).toBe("consumption-intent");
});

it("keeps one password grant through two waits to taking the name, and refuses it once setup has moved on", async () => {
  const f = await fixture();
  const reconfirmation = await f.reconfirm();
  const first = await f.candidates(reconfirmation);
  expect(first.status).toBe(200);
  const { preparation } = (await first.json()) as Preparation;
  expect(preparation.status).toBe("waiting");
  internet.clock.advance(30_000);
  f.comparisonId = await f.compareClocks();
  const second = await f.candidates(reconfirmation);
  expect(second.status).toBe(200);
  expect(((await second.json()) as Preparation).preparation).toMatchObject({
    status: "waiting",
    targetMs: preparation.targetMs,
  });
  internet.clock.set(preparation.targetMs + 1);
  f.comparisonId = await f.compareClocks();
  const taken = await f.candidates(reconfirmation);
  expect(taken.status).toBe(200);
  const { state } = await taken.json();
  expect(state.status).toBe("consumption-intent");
  const again = await f.post(
    "/setup-api/first-setup/candidates",
    { module: MODULE, proposal: { comparisonId: f.comparisonId }, reconfirmation },
    f.headers(state),
  );
  expect(again.status).toBe(409);
  expect((await again.json()).error.code).toBe("setup.attempt_conflict");
});

it("leaves the grant unspent when the clocks disagree", async () => {
  const f = await fixture();
  const reconfirmation = await f.reconfirm();
  internet.offsetMs = 60_000;
  const refused = await f.candidates(reconfirmation, await f.compareClocks());
  internet.offsetMs = 0;
  expect((await refused.json()).error).toMatchObject({
    code: "sif.allocation_invalid",
    params: { reason: "clock_disagreement" },
  });
  const waiting = await f.candidates(reconfirmation, await f.compareClocks());
  expect(waiting.status).toBe(200);
  expect(((await waiting.json()) as Preparation).preparation.status).toBe("waiting");
});

it("refuses a wait with a garbage grant and records no wait", async () => {
  const f = await fixture();
  const refused = await f.candidates("x".repeat(43));
  expect(refused.status).toBe(403);
  expect((await refused.json()).error.code).toBe("setup.owner_required");
  await expect(readFile(ledger(f))).rejects.toMatchObject({ code: "ENOENT" });
});

it("refuses a take with an expired grant, spending nothing, and takes the name with a fresh one", async () => {
  let grantAgeMs = 0;
  const f = await fixture(undefined, {}, () => performance.now() + grantAgeMs);
  const reconfirmation = await f.reconfirm();
  const first = await f.candidates(reconfirmation);
  const { preparation } = (await first.json()) as Preparation;
  expect(preparation.status).toBe("waiting");
  internet.clock.advance(30_000);
  f.comparisonId = await f.compareClocks();
  expect(
    ((await (await f.candidates(reconfirmation)).json()) as Preparation).preparation.status,
  ).toBe("waiting");
  internet.clock.set(preparation.targetMs + 1);
  f.comparisonId = await f.compareClocks();
  grantAgeMs = 300_001;
  const expired = await f.candidates(reconfirmation);
  expect(expired.status).toBe(403);
  expect((await expired.json()).error.code).toBe("setup.owner_required");
  expect((await f.host.store.read())?.status).toBe("claimed");
  const entries = JSON.parse(await readFile(ledger(f), "utf8")).prepared.flatMap(
    (row: { value: { entries: { kind: string }[] } }) => row.value.entries.map((e) => e.kind),
  );
  expect(entries).not.toContain("intent");
  const taken = await f.candidates(await f.reconfirm());
  expect(taken.status).toBe(200);
  expect((await taken.json()).state.status).toBe("consumption-intent");
});

it("refuses a claimed-owner sender that named delivery cannot use before SMTP contact", async () => {
  let contacted = false;
  const f = await fixture(async () => {
    contacted = true;
    return { accepted: true };
  });
  const response = await f.post(
    "/setup-api/email-test",
    {
      email: {
        server: "smtp.example.test",
        port: 465,
        encryption: "tls",
        from: "a,b@example.test",
      },
    },
    f.headers(),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "email.settings_invalid", params: { field: "from" } },
  });
  expect(contacted).toBe(false);
});

it("refuses a claimed-owner mail server with no login before SMTP contact", async () => {
  let contacted = false;
  const f = await fixture(async () => {
    contacted = true;
    return { accepted: true };
  });
  const response = await f.post(
    "/setup-api/email-test",
    {
      email: {
        server: "smtp.example.test",
        port: 465,
        encryption: "tls",
        from: "owner@example.test",
        user: "",
        password: "",
      },
    },
    f.headers(),
  );
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({
    error: { code: "email.settings_invalid", params: { field: "user" } },
  });
  expect(contacted).toBe(false);
});

it("refuses a claimed-owner mail server that offers no login, through the real sender", async () => {
  const rig = await smtpRig("no-login", true);
  try {
    const f = await fixture((settings, recipient, options) =>
      sendSmtpTestMessage(settings, recipient, { ...options, ca: smtpTestTls.caCertPem }),
    );
    const response = await f.post(
      "/setup-api/email-test",
      {
        email: {
          server: "127.0.0.1",
          port: Number(new URL(rig.config.url).port),
          encryption: "tls",
          from: "owner@example.test",
          user: "owner",
          password: "mail-password",
        },
      },
      f.headers(),
    );
    expect({ status: response.status, body: await response.json() }).toEqual({
      status: 200,
      body: { accepted: false, code: "email.test_login_required" },
    });
    expect(rig.commands).toContain("EHLO");
    expect(rig.commands).not.toContain("MAIL");
    expect(rig.messages).toEqual([]);
  } finally {
    await rig.close();
  }
});
