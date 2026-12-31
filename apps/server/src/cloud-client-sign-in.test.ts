import { AppError } from "@waitron/shared";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { cloudFixture as fixture } from "../test/cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import type { PreparedSetupAdmin } from "./cloud-sign-in.js";

async function installedSignInFixture(setup = false, provisional = false, freshKey = false) {
  const callback = "https://box.waitron.test/cloud/pairing/callback";
  const code = randomBytes(32).toString("base64url");
  const key = generateKeyPairSync("ed25519");
  let attemptState = "awaiting_cloud";
  let challenge = "";
  let registered = false;
  const provisionalBusiness = { organisationId: randomUUID(), legalBusinessId: randomUUID() };
  let joinExisting = false;
  let loseComplete = false;
  let refusal: "transfer_pending" | "unavailable" | undefined;
  let loseRedeem = false;
  let expiredRequest: unknown;
  let wrongLogin = false;
  let accountEmail: unknown;
  const validProfile: Extract<
    import("@waitron/contract").PairingV4Claims,
    { action: "complete" }
  >["args"] = [
    "ES",
    "Bar Pepe",
    ["First", "", "28001", "Madrid", "Madrid"],
    "B-12345678",
    "Pepe SL",
  ];
  let profile = validProfile;
  const publicKey = key.publicKey.export({ format: "der", type: "spki" }).toString("base64url");
  const nodeId = randomUUID();
  let published = false;
  const f = await fixture(undefined, "test", async (values, _saved, _req, res) => {
    const [, origin, action, requestId, presentedKey, , , args] = values;
    if (
      action === "status" &&
      ((requestId === expiredRequest && !registered) || (!freshKey && presentedKey !== publicKey))
    ) {
      res.writeHead(400);
      res.end('{"error":"pairing_unavailable"}');
      return;
    }
    const answer: Record<string, unknown> = {
      requestId,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    };
    if (action === "start") {
      attemptState = "awaiting_cloud";
      const [redirectUri, state, codeChallenge] = args as string[];
      expect(redirectUri).toBe(callback);
      challenge = codeChallenge!;
      const url = new URL("/login", origin as string);
      url.search = new URLSearchParams({
        request_id: requestId as string,
        state: state!,
        code_challenge: wrongLogin ? code : challenge,
        code_challenge_method: "S256",
      }).toString();
      answer.authorizationUrl = url.href;
    } else if (action === "redeem") {
      const [submitted, verifier] = args as string[];
      expect(submitted).toBe(code);
      expect(createHash("sha256").update(verifier!).digest("base64url")).toBe(challenge);
      attemptState = "account_bound";
      if (loseRedeem) {
        res.destroy();
        return;
      }
    } else if (action === "complete") {
      if (refusal) {
        res.writeHead(refusal === "transfer_pending" ? 409 : 503);
        res.end(refusal === "transfer_pending" ? JSON.stringify({ error: refusal }) : "{}");
        return;
      }
      registered = true;
      attemptState = "complete";
      if (loseComplete) {
        res.destroy();
        return;
      }
    }
    answer.state = attemptState;
    if (attemptState === "account_bound" && accountEmail !== undefined)
      answer.accountEmail = accountEmail;
    if (registered || (provisional && attemptState === "account_bound"))
      answer[registered ? "registration" : "provisionalRegistration"] = {
        venueId: f.venueId,
        installationId: f.installationId,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
        ...(!registered && joinExisting && provisionalBusiness),
      };
    res.end(JSON.stringify(answer));
  });
  await f.options.forgetVenueId();
  if (!freshKey) {
    await mkdir(join(f.stateDir, "cloud"), { mode: 0o700 });
    const privateKey = key.privateKey
      .export({ format: "der", type: "pkcs8" })
      .toString("base64url");
    await writeFile(
      join(f.stateDir, "cloud/connection.json"),
      JSON.stringify({ version: 4, origin: f.options.origin, publicKey, privateKey }),
      { mode: 0o600 },
    );
  }
  const options = {
    ...f.options,
    readVenueId: async () => {
      if (setup && !published) throw new AppError("venue.not_found", {});
      return f.options.readVenueId();
    },
    forgetVenueId: () => f.options.forgetVenueId(),
    signIn: {
      callback,
      setup,
      readProfile: async () => profile,
      currentNodeId: () => (published ? nodeId : undefined),
    },
  };
  return {
    ...f,
    handMadeKey: publicKey,
    client: (configured = true) => createCloudConnection(configured ? options : f.options),
    binding: { tab: randomUUID(), session: randomUUID() },
    nodeId,
    restartAsPublished: (intent?: "demo" | "prepare") => {
      published = true;
      return createCloudConnection({
        ...options,
        signIn: {
          ...options.signIn,
          setup: false,
          demo: intent === "demo",
          prepare: intent === "prepare",
        },
      });
    },
    authorize: async () => {},
    code,
    joinExistingBusiness: () => {
      joinExisting = true;
    },
    loseRedeem: () => {
      loseRedeem = true;
    },
    loseComplete: () => {
      loseComplete = true;
    },
    refuseComplete: (reason?: typeof refusal) => {
      refusal = reason;
    },
    nameAccount: (value: unknown) => {
      accountEmail = value;
    },
    wrongLogin: () => {
      wrongLogin = true;
    },
    expire: () => {
      expiredRequest = f.requests.at(-1)?.[3];
    },
    invalidProfile: (name = "Bar\uD800") => {
      profile = ["ES", name, validProfile[2], validProfile[3], validProfile[4]];
    },
    correctProfile: () => {
      profile = validProfile;
    },
  };
}

const setupAdmin = {
  displayName: "Sam",
  firstNames: null,
  lastNames: null,
  email: "admin@example.test",
  passwordHash: "scrypt$" + "0".repeat(32) + "$" + "0".repeat(64),
  pinHash: "scrypt$" + "0".repeat(32) + "$" + "0".repeat(64),
};

it("persists the fresh Demo signing key before Start and reuses it after cancellation and restart", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
    const binding = { ...f.binding, kind: "setup", setupIntent: "demo" } as const;
    const client = f.client();
    const started = await client.startSignIn(binding, f.authorize, () => setupAdmin);
    const query = new URL(started.authorizationUrl!).searchParams;
    const key = f.requests[0]?.[4];
    expect(f.requests[0]?.slice(0, 3)).toEqual([
      "waitron-cloud-pair-demo-v1",
      f.options.origin,
      "start",
    ]);
    await expect(
      client.returnSignIn(
        binding,
        {
          requestId: query.get("request_id")!,
          state: query.get("state")!,
          error: "access_denied",
        },
        f.authorize,
      ),
    ).rejects.toMatchObject({ code: "cloud.request_unavailable" });
    expect(JSON.parse(await readFile(path, "utf8"))).not.toHaveProperty("attempt");
    await f.client().startSignIn(binding, f.authorize, () => setupAdmin);
    expect(f.requests[1]?.[4]).toBe(key);
  } finally {
    await f.close();
  }
});

it("does not blame another box when Cloud refuses a sign-in's registration", async () => {
  const f = await installedSignInFixture(true);
  const cloud = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({ error: "registration_conflict" }, { status: 400 }));
  try {
    await expect(
      f.client().startSignIn({ ...f.binding, kind: "setup" }, f.authorize, () => setupAdmin),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(cloud).toHaveBeenCalledOnce();
  } finally {
    cloud.mockRestore();
    await f.close();
  }
});

it("uses one key when Demo is chosen first and Prepare second", async () => {
  for (const freshKey of [false, true]) {
    const f = await installedSignInFixture(true, false, freshKey);
    try {
      const setup = f.client();
      const prepare = { ...f.binding, kind: "setup" } as const;
      await setup.startSignIn({ ...prepare, setupIntent: "demo" }, f.authorize, () => setupAdmin);
      expect(await setup.setupSignInAvailable()).toBe(true);
      await setup.startSignIn(prepare, f.authorize, () => setupAdmin);
      const [demoRequest, prepareRequest] = f.requests;
      expect([demoRequest?.[0], prepareRequest?.[0]]).toEqual([
        "waitron-cloud-pair-demo-v1",
        "waitron-cloud-pair-v5",
      ]);
      expect(prepareRequest?.[4]).toBe(demoRequest?.[4]);
      if (freshKey) continue;
      expect(prepareRequest?.[4]).toBe(f.handMadeKey);
      const path = join(f.stateDir, "cloud/connection.json");
      const saved = await readFile(path, "utf8");
      await setup.clearSetupAdmin(true);
      expect(await readFile(path, "utf8")).toBe(saved);
    } finally {
      await f.close();
    }
  }
});

type SignInFixture = Awaited<ReturnType<typeof installedSignInFixture>>;
async function signIn(
  f: SignInFixture,
  client: ReturnType<SignInFixture["client"]>,
  binding: Parameters<typeof client.startSignIn>[0],
) {
  const started = await client.startSignIn(
    binding,
    f.authorize,
    binding.kind && (() => setupAdmin),
  );
  const query = new URL(started.authorizationUrl!).searchParams;
  await client.returnSignIn(
    binding,
    { requestId: query.get("request_id")!, state: query.get("state")!, code: f.code },
    f.authorize,
  );
}
const signInOffer = { state: "not_connected", code: "", sameTabSignIn: true };

it.each(["Skip", "a closed tab", "a hand-made key"])(
  "connects an installed Prepare box in v5 after %s",
  async (before) => {
    const f = await installedSignInFixture(true, true, before !== "a hand-made key");
    try {
      if (before === "a closed tab") await signIn(f, f.client(), { ...f.binding, kind: "setup" });
      const setupKey = f.requests[0]?.[4];
      const setupRequests = f.requests.length;
      const dashboard = f.restartAsPublished("prepare");
      expect(await dashboard.status()).toEqual(signInOffer);
      expect(await dashboard.refresh()).toEqual(signInOffer);
      expect(await dashboard.check()).toEqual(signInOffer);
      await signIn(f, dashboard, { tab: randomUUID(), session: randomUUID() });
      const sent = f.requests.slice(setupRequests);
      expect(sent.map(([format, , action]) => [format, action])).toEqual([
        ["waitron-cloud-pair-v5", "start"],
        ["waitron-cloud-pair-v5", "redeem"],
        ["waitron-cloud-pair-v5", "complete"],
      ]);
      if (before === "a hand-made key") expect(sent[0]?.[4]).toBe(f.handMadeKey);
      if (before === "a closed tab") expect(sent[0]?.[4]).not.toBe(setupKey);
      expect((await dashboard.status()).registration?.installationId).toBe(f.installationId);
      expect(await f.options.readVenueId()).toBe(f.venueId);
    } finally {
      await f.close();
    }
  },
);

it("keeps a code-paired Prepare box connected, and signs in on Connect again with remote access still off", async () => {
  const f = await installedSignInFixture(true, true, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    const byCode = f.client(false);
    const { requestId } = await byCode.start();
    f.approve();
    await byCode.check();
    const { organisationId, legalBusinessId } = f;
    await byCode.complete({ requestId: requestId!, organisationId, legalBusinessId }, f.authorize);
    const paired = await readFile(path, "utf8");
    const dashboard = f.restartAsPublished("prepare");
    expect(await dashboard.start()).toMatchObject({ state: "complete" });
    expect(await readFile(path, "utf8")).toBe(paired);

    const stopped = { ...JSON.parse(paired), remoteAccessEnabled: false };
    stopped.lifecycle = { unavailable: false, revoked: true };
    await writeFile(path, JSON.stringify(stopped));
    const codeRequests = f.requests.length;
    expect(await dashboard.start(false, f.authorize)).toEqual(signInOffer);
    expect(await f.options.readVenueId()).toBeNull();
    await signIn(f, f.restartAsPublished("prepare"), f.binding);
    expect(f.requests.slice(codeRequests).map(([format]) => format)).toEqual(
      Array.from({ length: 3 }, () => "waitron-cloud-pair-v5"),
    );
    expect(f.requests.at(-1)?.[4]).not.toBe(stopped.publicKey);
    expect(await dashboard.status()).toMatchObject({
      state: "complete",
      remoteAccessEnabled: false,
    });
  } finally {
    await f.close();
  }
});

async function pairByCode(f: SignInFixture) {
  const byCode = f.client(false);
  const { requestId } = await byCode.start();
  f.approve();
  await byCode.check();
  const { organisationId, legalBusinessId } = f;
  await byCode.complete({ requestId: requestId!, organisationId, legalBusinessId }, f.authorize);
  return byCode;
}

/** Connected by code, then stopped from Cloud: the state Connect again starts from. */
async function stoppedCodePairing(f: SignInFixture, remoteAccessEnabled?: boolean) {
  await pairByCode(f);
  const path = join(f.stateDir, "cloud/connection.json");
  const stopped = { ...JSON.parse(await readFile(path, "utf8")), remoteAccessEnabled };
  stopped.lifecycle = { unavailable: false, revoked: true };
  await writeFile(path, JSON.stringify(stopped));
  f.forgetPairings();
  return { path, publicKey: stopped.publicKey as string };
}

it.each(
  (["sign-in", "Start, then sign-in", "code"] as const).flatMap((route) =>
    [false, true, undefined].map((remoteAccess) => ({ route, remoteAccess })),
  ),
)(
  "keeps remote access $remoteAccess when Connect again is interrupted and the box connects by $route",
  async ({ route, remoteAccess }) => {
    const f = await installedSignInFixture(true, true, true);
    try {
      const { path, publicKey } = await stoppedCodePairing(f, remoteAccess);
      const saved = await readFile(path, "utf8");
      const restart = () => (route === "code" ? f.client(false) : f.restartAsPublished("prepare"));
      const { forgetVenueId } = f.options;
      f.options.forgetVenueId = async () => {
        await forgetVenueId();
        throw new Error("the box stopped");
      };
      await expect(restart().start(false, f.authorize)).rejects.toThrow("the box stopped");
      expect(await f.options.readVenueId()).toBeNull();
      expect(await readFile(path, "utf8")).toBe(saved);

      const restarted = restart();
      expect(await restarted.status()).toMatchObject({ state: "not_connected" });
      if (route === "code") await pairByCode(f);
      else {
        if (route !== "sign-in") expect(await restarted.start()).toEqual(signInOffer);
        await signIn(f, restarted, f.binding);
      }
      expect(await restarted.status()).toMatchObject({
        state: "complete",
        remoteAccessEnabled: remoteAccess ?? true,
      });
      expect(f.requests.at(-1)?.[4]).not.toBe(publicKey);
    } finally {
      await f.close();
    }
  },
);

it("offers the same sign-in when Connect again or Start is repeated on a Prepare box", async () => {
  const f = await installedSignInFixture(true, true, true);
  try {
    const { path } = await stoppedCodePairing(f, false);
    const dashboard = f.restartAsPublished("prepare");
    expect(await dashboard.start(false, f.authorize)).toEqual(signInOffer);
    const saved = await readFile(path, "utf8");
    const requests = f.requests.length;
    expect(await dashboard.start(false, f.authorize)).toEqual(signInOffer);
    expect(await dashboard.start()).toEqual(signInOffer);
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(f.requests).toHaveLength(requests);
  } finally {
    await f.close();
  }
});

it.each(["Demo", "development Live", "restored Prepare"])(
  "refuses Start beside a sign-in key on a %s box",
  async (box) => {
    const f = await installedSignInFixture(true);
    try {
      const path = join(f.stateDir, "cloud/connection.json");
      const saved = await readFile(path, "utf8");
      if (box === "restored Prepare") await f.options.recordVenueId(f.venueId);
      const dashboard = f.restartAsPublished(
        box === "Demo" ? "demo" : box === "restored Prepare" ? "prepare" : undefined,
      );
      for (const reconnect of [undefined, f.authorize])
        await expect(dashboard.start(false, reconnect)).rejects.toMatchObject({
          code: "cloud.binding_conflict",
        });
      expect(await readFile(path, "utf8")).toBe(saved);
      expect(f.requests).toEqual([]);
    } finally {
      await f.close();
    }
  },
);

it("leads a lapsed code request on a Prepare box to sign-in", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    await f.client(false).start();
    const dashboard = f.restartAsPublished("prepare");
    expect(await dashboard.check()).toMatchObject({ state: "awaiting_cloud" });
    f.unavailable();
    expect(await dashboard.start(true)).toEqual(signInOffer);
    await signIn(f, dashboard, f.binding);
    expect(f.requests.map(([format, , action]) => `${format} ${action}`)).toEqual([
      "waitron-cloud-pair-v3 start",
      "waitron-cloud-pair-v3 status",
      "waitron-cloud-pair-v3 status",
      "waitron-cloud-pair-v5 start",
      "waitron-cloud-pair-v5 redeem",
      "waitron-cloud-pair-v5 complete",
    ]);
  } finally {
    await f.close();
  }
});

it("still pairs a restored Prepare box by code when its database names a Cloud venue", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    await f.options.recordVenueId(f.venueId);
    const dashboard = f.restartAsPublished("prepare");
    expect(await dashboard.status()).toHaveProperty("signupUrl", f.options.origin + "/signup");
    await expect(dashboard.startSignIn(f.binding, f.authorize)).rejects.toMatchObject({
      code: "cloud.binding_conflict",
    });
    expect(await dashboard.start()).toMatchObject({ state: "awaiting_cloud" });
    expect(f.requests.map(([format]) => format)).toEqual(["waitron-cloud-pair-v3"]);
  } finally {
    await f.close();
  }
});

it("ignores a setup key in production", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    await signIn(f, f.client(), { ...f.binding, kind: "setup" });
    const path = join(f.stateDir, "cloud/connection.json");
    const saved = await readFile(path, "utf8");
    const live = createCloudConnection({ ...f.options, environment: "production" });
    expect(await live.status()).toEqual({
      state: "not_connected",
      code: "",
      signupUrl: f.options.origin + "/signup",
    });
    expect(await live.refresh()).toMatchObject({ state: "not_connected" });
    expect(await readFile(path, "utf8")).toBe(saved);
    await expect(live.start()).resolves.toMatchObject({ environment: "production" });
  } finally {
    await f.close();
  }
});

it("keeps ordinary Cloud pairing available if another setup mode follows Demo", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup", setupIntent: "demo" } as const;
    await setup.startSignIn(binding, f.authorize, () => setupAdmin);
    await setup.clearSetupAdmin(true);
    const ordinary = f.client(false);
    expect(await ordinary.status()).toHaveProperty("signupUrl", f.options.origin + "/signup");
    await expect(ordinary.start()).resolves.toMatchObject({ state: "awaiting_cloud" });
  } finally {
    await f.close();
  }
});

it("keeps Cloud disconnected after Skip on a fresh public Demo with no saved attempt", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    const demo = f.restartAsPublished("demo");
    expect(await demo.status()).toEqual({ state: "not_connected", code: "", configured: false });
    await expect(demo.start()).rejects.toMatchObject({ code: "cloud.not_configured" });
    expect(f.requests).toEqual([]);
  } finally {
    await f.close();
  }
});

it.each([undefined, "demo" as const])(
  "leaves a fresh key absent until setup admission and administrator validation succeed (%s)",
  async (setupIntent) => {
    const f = await installedSignInFixture(true, false, true);
    try {
      const path = join(f.stateDir, "cloud/connection.json");
      const client = f.client();
      const binding = { ...f.binding, kind: "setup", setupIntent } as const;
      await expect(
        client.startSignIn(
          binding,
          async () => {
            throw new AppError("setup.owner_required", {});
          },
          () => setupAdmin,
        ),
      ).rejects.toMatchObject({ code: "setup.owner_required" });
      await expect(
        client.startSignIn(binding, f.authorize, () => {
          throw new AppError("setup.request_invalid", { field: "admin.email" });
        }),
      ).rejects.toMatchObject({ code: "setup.request_invalid" });
      await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
      await expect(client.startSignIn(binding, f.authorize)).rejects.toMatchObject({
        code: "cloud.not_configured",
      });
      expect(f.requests).toEqual([]);
    } finally {
      await f.close();
    }
  },
);

it.each([
  ['{"version":1}', "demo" as const],
  ["invalid", "demo" as const],
  ['{"version":1}', undefined],
  ["invalid", undefined],
])("keeps a legacy or invalid connection file intact (%s, %s)", async (saved, setupIntent) => {
  const f = await installedSignInFixture(true, false, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    await mkdir(join(f.stateDir, "cloud"), { mode: 0o700 });
    await writeFile(path, saved, { mode: 0o600 });
    const binding = { ...f.binding, kind: "setup", setupIntent } as const;
    await expect(
      f.client().startSignIn(binding, f.authorize, () => setupAdmin),
    ).rejects.toMatchObject({ code: "cloud.state_invalid" });
    if (saved === "invalid")
      await expect(
        f.restartAsPublished("prepare").startSignIn(f.binding, f.authorize),
      ).rejects.toMatchObject({ code: "cloud.state_invalid" });
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(f.requests).toEqual([]);
  } finally {
    await f.close();
  }
});

async function rememberSetupCloudEmail(stateDir: string) {
  const path = join(stateDir, "cloud/connection.json");
  const saved = JSON.parse(await readFile(path, "utf8"));
  saved.attempt.emailRelayEnabled = true;
  await writeFile(path, JSON.stringify(saved), { mode: 0o600 });
}

it.each([
  { provisional: false, setupIntent: undefined },
  { provisional: true, setupIntent: undefined },
  { provisional: false, setupIntent: "demo" as const },
  { provisional: false, setupIntent: "demo" as const, freshKey: true },
  { provisional: false, setupIntent: undefined, freshKey: true },
  { provisional: true, setupIntent: undefined, freshKey: true },
])(
  "files early setup only after local publication ($setupIntent, provisional IDs: $provisional, fresh key: $freshKey)",
  async ({ provisional, setupIntent, freshKey }) => {
    const f = await installedSignInFixture(true, provisional, freshKey);
    try {
      const client = f.client();
      const binding = { ...f.binding, kind: "setup" as const, setupIntent };
      const format =
        setupIntent === "demo" ? "waitron-cloud-pair-demo-v1" : "waitron-cloud-pair-v5";
      const { authorizationUrl } = await client.startSignIn(
        binding,
        f.authorize,
        freshKey ? () => setupAdmin : undefined,
      );
      expect(f.requests[0]?.[0]).toBe(format);
      const query = new URL(authorizationUrl!).searchParams;
      const reply = {
        requestId: query.get("request_id")!,
        state: query.get("state")!,
        code: f.code,
      };
      await expect(client.returnSignIn(f.binding, reply, f.authorize)).rejects.toMatchObject({
        code: "cloud.binding_conflict",
      });
      await client.returnSignIn(binding, reply, f.authorize);
      expect(f.requests.map((request) => request[2])).toEqual(["start", "redeem"]);
      expect(await f.options.readVenueId()).toBeNull();

      const restarted = f.restartAsPublished(setupIntent ?? (freshKey ? "prepare" : undefined));
      await client.publishSetupSignIn({ ...binding, tab: randomUUID() }, f.nodeId);
      if (setupIntent === "demo")
        await client.publishSetupSignIn({ ...binding, setupIntent: undefined }, f.nodeId);
      await restarted.refresh();
      expect(f.requests.map((request) => request[2])).toEqual(["start", "redeem"]);

      await client.publishSetupSignIn(binding, f.nodeId);
      if (provisional) await rememberSetupCloudEmail(f.stateDir);
      f.loseComplete();
      await expect(restarted.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
      expect(await f.options.readVenueId()).toBeNull();
      await restarted.refresh();
      expect(f.requests.map((request) => request[2])).toEqual([
        "start",
        "redeem",
        "status",
        "complete",
        "status",
      ]);
      expect(await f.options.readVenueId()).toBe(f.venueId);
      expect(await restarted.emailRelayEnabled()).toBe(provisional);
      expect(await restarted.paidEmailRelayEnabled()).toBe(provisional);
      expect(f.requests.map((request) => [request[0], request[5]])).toEqual(
        Array.from({ length: 5 }, () => [format, "test"]),
      );
      expect(new Set(f.requests.map((request) => request[4]))).toEqual(
        new Set([f.requests[0]?.[4]]),
      );
      if (setupIntent === "demo") {
        const path = join(f.stateDir, "cloud/connection.json");
        const saved = JSON.parse(await readFile(path, "utf8"));
        saved.lifecycle = { unavailable: false, revoked: true };
        await writeFile(path, JSON.stringify(saved));
        const withoutCallback = f.client(false);
        await expect(withoutCallback.start(false, f.authorize)).rejects.toMatchObject({
          code: "cloud.binding_conflict",
        });
        expect(await f.options.readVenueId()).toBe(f.venueId);
        expect(f.requests).toHaveLength(5);
      }
    } finally {
      await f.close();
    }
  },
);

it.each([false, true])(
  "names a pending offer on Dashboard retry and connects after it ends (expired setup: %s)",
  async (expired) => {
    const f = await installedSignInFixture(true, true);
    try {
      f.joinExistingBusiness();
      f.refuseComplete("transfer_pending");
      const binding = { ...f.binding, kind: "setup" as const };
      await signIn(f, f.client(), binding);
      await f.client().publishSetupSignIn(binding, f.nodeId);
      const box = f.restartAsPublished("prepare");
      await expect(box.refresh()).rejects.toMatchObject({ reason: "transfer_pending" });
      if (expired) {
        f.expire();
        await expect(signIn(f, box, f.binding)).rejects.toMatchObject({
          reason: "transfer_pending",
        });
      }
      await expect(box.startSignIn(f.binding, f.authorize)).rejects.toMatchObject({
        code: "cloud.binding_conflict",
        params: { reason: "transfer_pending", accountUrl: f.options.origin + "/account" },
      });
      f.refuseComplete();
      await expect(box.startSignIn(f.binding, f.authorize)).resolves.toEqual({});
      expect((await box.status()).registration).toMatchObject({
        venueId: f.venueId,
        legalBusinessId: f.legalBusinessId,
      });
    } finally {
      await f.close();
    }
  },
);

it.each([false, true])(
  "saves the matching business and group after setup (lost reply: %s)",
  async (lost) => {
    const f = await installedSignInFixture(true, true);
    try {
      f.joinExistingBusiness();
      const binding = { ...f.binding, kind: "setup" as const };
      await signIn(f, f.client(), binding);
      await f.client().publishSetupSignIn(binding, f.nodeId);
      const restarted = f.restartAsPublished("prepare");
      if (lost) {
        f.loseComplete();
        await expect(restarted.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
      }
      await restarted.refresh();
      expect((await f.restartAsPublished("prepare").status()).registration).toEqual({
        venueId: f.venueId,
        installationId: f.installationId,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
      });
    } finally {
      await f.close();
    }
  },
);

it.each([
  { connected: "a Dashboard sign-in", from: "dashboard" as const },
  { connected: "a published setup sign-in", from: "prepare" as const },
  { connected: "a published setup sign-in", from: "demo" as const },
  { connected: "a lost completion reply", from: "prepare" as const, lost: true },
  { connected: "a lost completion reply", from: "demo" as const, lost: true },
])("keeps the business's legal name after $connected ($from)", async ({ from, lost }) => {
  const setup = from !== "dashboard";
  const f = await installedSignInFixture(setup, setup);
  try {
    const intent = from === "demo" ? from : undefined;
    const binding = {
      ...f.binding,
      ...(setup && { kind: "setup" as const, setupIntent: intent }),
    };
    await signIn(f, f.client(), binding);
    if (setup) {
      await f.client().publishSetupSignIn(binding, f.nodeId);
      const restarted = f.restartAsPublished(from);
      if (lost) {
        f.loseComplete();
        await expect(restarted.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
      }
      await restarted.refresh();
    }
    expect(f.requests.at(-1)?.[2]).toBe(lost ? "status" : "complete");
    const reopened = setup ? f.restartAsPublished(from) : f.client();
    expect(await reopened.status()).toMatchObject({
      state: "complete",
      legalBusinessId: f.legalBusinessId,
      legalBusinessName: "Pepe SL",
    });
  } finally {
    await f.close();
  }
});

it("keeps an expired Demo on its saved sign-in when Cloud has no completed registration", async () => {
  const f = await installedSignInFixture(true);
  try {
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup", setupIntent: "demo" } as const;
    const query = new URL((await setup.startSignIn(binding, f.authorize)).authorizationUrl!)
      .searchParams;
    await setup.returnSignIn(
      binding,
      { requestId: query.get("request_id")!, state: query.get("state")!, code: f.code },
      f.authorize,
    );
    await setup.publishSetupSignIn(binding, f.nodeId);
    const dashboard = f.restartAsPublished("demo");
    f.refuseComplete("unavailable");
    await expect(dashboard.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    vi.setSystemTime(Date.now() + 600_001);

    expect(await dashboard.status()).toMatchObject({ sameTabSignIn: true });
    await expect(dashboard.startSignIn(f.binding, f.authorize)).rejects.toMatchObject({
      code: "cloud.request_unavailable",
    });
    expect(f.requests.map((request) => request[2])).toEqual([
      "start",
      "redeem",
      "status",
      "complete",
      "status",
    ]);
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it("keeps the Dashboard sign-in unavailable when Demo setup was skipped", async () => {
  const f = await installedSignInFixture(true);
  try {
    const dashboard = f.restartAsPublished("demo");
    expect(await dashboard.status()).toMatchObject({ configured: false });
    await expect(dashboard.startSignIn(f.binding, f.authorize)).rejects.toMatchObject({
      code: "cloud.request_unavailable",
    });
    expect(f.requests).toHaveLength(0);
  } finally {
    await f.close();
  }
});

it("replaces a Prepare attempt with a Demo attempt from any browser, where a new tab can start Demo again", async () => {
  const f = await installedSignInFixture(true);
  try {
    const setup = f.client();
    const prepare = { ...f.binding, kind: "setup" } as const;
    const demo = { ...prepare, setupIntent: "demo" } as const;
    const first = new URL((await setup.startSignIn(prepare, f.authorize)).authorizationUrl!)
      .searchParams;
    const oldReturn = {
      requestId: first.get("request_id")!,
      state: first.get("state")!,
      code: f.code,
    };
    await setup.returnSignIn(prepare, oldReturn, f.authorize);
    const otherBrowser = await setup.startSignIn({ ...demo, session: randomUUID() }, f.authorize);
    expect(otherBrowser.authorizationUrl).toContain("/login");
    const changed = await setup.startSignIn(demo, f.authorize);
    expect(changed.authorizationUrl).toContain("/login");
    await expect(setup.returnSignIn(prepare, oldReturn, f.authorize)).rejects.toMatchObject({
      code: "cloud.binding_conflict",
    });
    const newTab = await setup.startSignIn({ ...demo, tab: randomUUID() }, f.authorize);
    expect(newTab.authorizationUrl).toContain("/login");
    expect(newTab.authorizationUrl).not.toBe(changed.authorizationUrl);
  } finally {
    await f.close();
  }
});

it.each([
  ["a new tab of the same browser", "before"],
  ["a new tab of the same browser", "after"],
  ["another device", "before"],
  ["another device", "after"],
])("starts a new setup sign-in from %s %s the older tab signed in", async (who, when) => {
  const f = await installedSignInFixture(true, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    const setup = f.client();
    const older = { ...f.binding, kind: "setup" } as const;
    const newer = {
      ...older,
      tab: randomUUID(),
      ...(who === "another device" && { session: randomUUID() }),
    };
    const olderAdmin = { ...setupAdmin, displayName: "Older" };
    const proof = (url: string) => {
      const query = new URL(url).searchParams;
      return {
        requestId: query.get("request_id")!,
        state: query.get("state")!,
        code: f.code,
      };
    };
    const first = await setup.startSignIn(older, f.authorize, () => olderAdmin);
    const oldReturn = proof(first.authorizationUrl!);
    if (when === "after") await setup.returnSignIn(older, oldReturn, f.authorize);

    const { publicKey } = JSON.parse(await readFile(path, "utf8"));
    const sent = f.requests.length;
    const second = await setup.startSignIn(newer, f.authorize, () => setupAdmin);
    const newReturn = proof(second.authorizationUrl!);
    expect(newReturn.requestId).not.toBe(oldReturn.requestId);
    expect(f.requests.slice(sent).map((request) => request[2])).toEqual(["start"]);
    expect(f.requests.at(-1)?.[4]).toBe(f.requests[0]?.[4]);
    expect(JSON.parse(await readFile(path, "utf8")).publicKey).toBe(publicKey);

    await expect(setup.returnSignIn(older, oldReturn, f.authorize)).rejects.toMatchObject({
      code: "cloud.binding_conflict",
    });
    await expect(setup.readSetupAdmin(older, false)).rejects.toMatchObject({
      code: "cloud.request_unavailable",
    });
    const lookup = (binding: typeof older) =>
      setup.setupAddressLookup(binding, undefined, f.authorize, new AbortController().signal);
    expect(await lookup(older)).toEqual({ available: false });

    await setup.returnSignIn(newer, newReturn, f.authorize);
    expect(await lookup(newer)).toEqual({ available: true });
    expect(await lookup(older)).toEqual({ available: false });
    expect(await setup.readSetupAdmin(newer, false)).toEqual(setupAdmin);
  } finally {
    await f.close();
  }
});

it("ends a signed-in Prepare attempt when a new tab of the same browser chooses Demo", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    const setup = f.client();
    const prepare = { ...f.binding, kind: "setup" } as const;
    const demo = { ...prepare, tab: randomUUID(), setupIntent: "demo" } as const;
    await signIn(f, setup, prepare);
    const started = await setup.startSignIn(demo, f.authorize, () => setupAdmin);
    expect(started.authorizationUrl).toContain("/login");
    expect(f.requests.at(-1)?.slice(0, 3)).toEqual([
      "waitron-cloud-pair-demo-v1",
      f.options.origin,
      "start",
    ]);
    await expect(setup.readSetupAdmin(prepare, false)).rejects.toMatchObject({
      code: "cloud.request_unavailable",
    });
  } finally {
    await f.close();
  }
});

it("keeps a setup sign-in with its own tab once the venue is recorded", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup" } as const;
    await signIn(f, setup, binding);
    await setup.publishSetupSignIn(binding, f.nodeId);
    const saved = await readFile(path, "utf8");
    for (const setupIntent of [undefined, "demo"] as const)
      await expect(
        setup.startSignIn(
          { ...binding, tab: randomUUID(), setupIntent },
          f.authorize,
          () => setupAdmin,
        ),
      ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(await setup.startSignIn(binding, f.authorize, () => setupAdmin)).toEqual({});
  } finally {
    await f.close();
  }
});

it.each([
  ["Prepare", undefined],
  ["Demo", "demo"],
] as const)(
  "names the Cloud account, not the administrator, to the %s tab that signed in",
  async (_name, setupIntent) => {
    const f = await installedSignInFixture(true, true);
    try {
      f.nameAccount("owner@cloud.example.test");
      const binding = { ...f.binding, kind: "setup", ...(setupIntent && { setupIntent }) } as const;
      await signIn(f, f.client(), binding);
      const restarted = f.client();
      expect(await restarted.setupStaffEmailStatus(binding)).toMatchObject({
        accountEmail: "owner@cloud.example.test",
      });
      for (const other of [
        { ...binding, tab: randomUUID() },
        { ...binding, session: randomUUID() },
      ])
        await expect(restarted.setupStaffEmailStatus(other)).rejects.toMatchObject({
          code: "cloud.binding_conflict",
        });
    } finally {
      await f.close();
    }
  },
);

it("names the account when Cloud's answer to the return was lost", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    f.nameAccount("owner@cloud.example.test");
    f.loseRedeem();
    const client = f.client();
    const binding = { ...f.binding, kind: "setup" } as const;
    await expect(signIn(f, client, binding)).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await client.setupStaffEmailStatus(binding)).not.toHaveProperty("accountEmail");
    expect(await client.startSignIn(binding, f.authorize, () => setupAdmin)).toEqual({});
    expect(await client.setupStaffEmailStatus(binding)).toMatchObject({
      accountEmail: "owner@cloud.example.test",
    });
  } finally {
    await f.close();
  }
});

it.each([
  undefined,
  null,
  7,
  "",
  "not an address",
  "a@" + "b".repeat(320),
  "ana\u0000@cloud.example.test",
  "ana@\u202ecloud.example.test",
])("signs in without an account name when Cloud sends %j", async (sent) => {
  const f = await installedSignInFixture(true, true);
  try {
    f.nameAccount(sent);
    const binding = { ...f.binding, kind: "setup" } as const;
    await signIn(f, f.client(), binding);
    expect(await f.client().setupStaffEmailStatus(binding)).toEqual({ status: "available" });
  } finally {
    await f.close();
  }
});

it("drops the account's address with the administrator's details, and stays readable with a bad one", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    f.nameAccount("owner@cloud.example.test");
    const path = join(f.stateDir, "cloud/connection.json");
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup" } as const;
    await signIn(f, setup, binding);
    const saved = JSON.parse(await readFile(path, "utf8"));
    expect(saved.attempt.accountEmail).toBe("owner@cloud.example.test");
    saved.attempt.accountEmail = "not an address";
    await writeFile(path, JSON.stringify(saved));
    expect(await setup.setupStaffEmailStatus(binding)).toMatchObject({ status: "available" });
    await setup.clearSetupAdmin();
    const attempt = { ...saved.attempt };
    delete attempt.accountEmail;
    delete saved.setupAdmin;
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ ...saved, attempt });
    await writeFile(path, JSON.stringify(saved));
    await setup.clearSetupAdmin();
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ ...saved, attempt });
  } finally {
    await f.close();
  }
});

it("starts again for another account with the same key and administrator, and a new request", async () => {
  const f = await installedSignInFixture(true, true, true);
  try {
    f.nameAccount("first@cloud.example.test");
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup" } as const;
    await signIn(f, setup, binding);
    const first = f.requests[0]!;
    const held = vi.fn((saved: PreparedSetupAdmin | undefined) => saved!);
    const again = await setup.startSignIn(binding, f.authorize, held, true);
    expect(held).toHaveBeenCalledWith(setupAdmin);
    const query = new URL(again.authorizationUrl!).searchParams;
    const start = f.requests.at(-1)!;
    expect(start[2]).toBe("start");
    expect(start[4]).toBe(first[4]);
    expect(start[3]).not.toBe(first[3]);
    expect(await setup.setupStaffEmailStatus(binding)).toEqual({ status: "unavailable" });
    f.nameAccount("second@cloud.example.test");
    await setup.returnSignIn(
      binding,
      { requestId: query.get("request_id")!, state: query.get("state")!, code: f.code },
      f.authorize,
    );
    expect(await setup.setupStaffEmailStatus(binding)).toMatchObject({
      accountEmail: "second@cloud.example.test",
    });
    expect(await setup.readSetupAdmin(binding, false)).toEqual(setupAdmin);
  } finally {
    await f.close();
  }
});

it.each(["another tab", "another browser", "the venue already saved"])(
  "keeps the sign-in when another account is asked for with %s",
  async (from) => {
    const f = await installedSignInFixture(true, true);
    try {
      const path = join(f.stateDir, "cloud/connection.json");
      const setup = f.client();
      const binding = { ...f.binding, kind: "setup" } as const;
      await signIn(f, setup, binding);
      if (from === "the venue already saved") await setup.publishSetupSignIn(binding, f.nodeId);
      const saved = await readFile(path, "utf8");
      const sent = f.requests.length;
      await expect(
        setup.startSignIn(
          {
            ...binding,
            ...(from === "another tab" && { tab: randomUUID() }),
            ...(from === "another browser" && { session: randomUUID() }),
          },
          f.authorize,
          () => setupAdmin,
          true,
        ),
      ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
      expect(await readFile(path, "utf8")).toBe(saved);
      expect(f.requests).toHaveLength(sent);
    } finally {
      await f.close();
    }
  },
);

it("a venue being saved cannot be interrupted by another device", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup" } as const;
    await signIn(f, setup, binding);
    await setup.publishSetupSignIn(binding, f.nodeId);
    const saved = await readFile(path, "utf8");
    const sent = f.requests.length;
    for (const tab of [binding.tab, randomUUID()])
      for (const setupIntent of [undefined, "demo"] as const)
        await expect(
          setup.startSignIn(
            { kind: "setup", tab, session: randomUUID(), setupIntent },
            f.authorize,
            () => setupAdmin,
          ),
        ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(f.requests).toHaveLength(sent);
  } finally {
    await f.close();
  }
});

it.each([
  ["another device's press", "the administrator is refused"],
  ["another device's press", "permission ends"],
  ["a new tab's press", "the administrator is refused"],
  ["a new tab's press", "permission ends"],
  ["the same tab's switch to Demo", "the administrator is refused"],
  ["the same tab's switch to Demo", "permission ends"],
])("keeps the saved setup sign-in when %s fails because %s", async (press, refusal) => {
  const f = await installedSignInFixture(true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    const setup = f.client();
    const older = { ...f.binding, kind: "setup" } as const;
    await setup.startSignIn(older, f.authorize, () => setupAdmin);
    const saved = JSON.parse(await readFile(path, "utf8"));
    saved.setupAdmin.expiresAt = Date.now() - 1;
    await writeFile(path, JSON.stringify(saved));

    const next =
      press === "the same tab's switch to Demo"
        ? ({ ...older, setupIntent: "demo" } as const)
        : {
            ...older,
            tab: randomUUID(),
            ...(press === "another device's press" && { session: randomUUID() }),
          };
    const refused = new AppError("setup.owner_required", {});
    const authorize = vi.fn(f.authorize);
    const prepareAdmin = vi.fn(() => setupAdmin);
    if (refusal === "permission ends")
      authorize.mockResolvedValueOnce(undefined).mockRejectedValueOnce(refused);
    else
      prepareAdmin.mockImplementationOnce(() => {
        throw refused;
      });
    await expect(setup.startSignIn(next, authorize, prepareAdmin)).rejects.toBe(refused);
    expect(prepareAdmin).toHaveBeenCalledOnce();
    expect(JSON.parse(await readFile(path, "utf8")).attempt).toEqual(saved.attempt);
    expect(f.requests).toHaveLength(1);
  } finally {
    await f.close();
  }
});

it("carries a live setup sign-in into the Dashboard from another tab of the same browser", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    await signIn(f, f.client(), { ...f.binding, kind: "setup" });
    const before = JSON.parse(await readFile(path, "utf8")).attempt;
    await f.restartAsPublished().startSignIn({ ...f.binding, tab: randomUUID() }, f.authorize);
    expect(JSON.parse(await readFile(path, "utf8")).attempt).toMatchObject({
      resumeSetup: true,
      provisionalRegistration: before.provisionalRegistration,
    });
  } finally {
    await f.close();
  }
});

it("refuses a setup press from another tab while a Dashboard sign-in is live", async () => {
  const f = await installedSignInFixture(true);
  try {
    const path = join(f.stateDir, "cloud/connection.json");
    await f.restartAsPublished().startSignIn(f.binding, f.authorize);
    const saved = await readFile(path, "utf8");
    await expect(
      f
        .client()
        .startSignIn(
          { ...f.binding, kind: "setup", tab: randomUUID() },
          f.authorize,
          () => setupAdmin,
        ),
    ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(await readFile(path, "utf8")).toBe(saved);
    expect(f.requests).toHaveLength(1);
  } finally {
    await f.close();
  }
});

it("lets another browser choose Demo after an abandoned Prepare sign-in expires", async () => {
  const f = await installedSignInFixture(true);
  try {
    const setup = f.client();
    await setup.startSignIn({ ...f.binding, kind: "setup" }, f.authorize);
    vi.setSystemTime(Date.now() + 600_001);
    await expect(
      setup.startSignIn(
        {
          kind: "setup",
          setupIntent: "demo",
          tab: randomUUID(),
          session: randomUUID(),
        },
        f.authorize,
      ),
    ).resolves.toHaveProperty("authorizationUrl");
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it("refuses an expired Cloud choice before provisioning, while Skip can still use the held administrator", async () => {
  const f = await installedSignInFixture(true);
  const hash = `scrypt$${"0".repeat(32)}$${"0".repeat(64)}`;
  const admin = {
    displayName: "Sam",
    firstNames: null,
    lastNames: null,
    email: "admin@example.test",
    passwordHash: hash,
    pinHash: hash,
  };
  try {
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup", setupIntent: "demo" } as const;
    const query = new URL(
      (await setup.startSignIn(binding, f.authorize, () => admin)).authorizationUrl!,
    ).searchParams;
    await setup.returnSignIn(
      binding,
      { requestId: query.get("request_id")!, state: query.get("state")!, code: f.code },
      f.authorize,
    );
    await expect(setup.readSetupAdmin(binding, false, true)).resolves.toEqual(admin);
    await expect(
      setup.readSetupAdmin({ ...binding, setupIntent: undefined }, false),
    ).rejects.toMatchObject({
      code: "cloud.request_unavailable",
    });
    vi.setSystemTime(Date.now() + 600_001);
    await expect(setup.readSetupAdmin(binding, false, true)).rejects.toMatchObject({
      code: "cloud.request_unavailable",
    });
    await expect(setup.readSetupAdmin(binding, false)).resolves.toEqual(admin);
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it.each(["restart sign-in", "retry callback"])(
  "recovers a lost setup redemption reply on %s",
  async (retry) => {
    const f = await installedSignInFixture(true, true);
    try {
      const binding = { ...f.binding, kind: "setup" as const };
      const { authorizationUrl } = await f.client().startSignIn(binding, f.authorize);
      const query = new URL(authorizationUrl!).searchParams;
      const proof = {
        requestId: query.get("request_id")!,
        state: query.get("state")!,
        code: f.code,
      };
      f.loseRedeem();
      await expect(f.client().returnSignIn(binding, proof, f.authorize)).rejects.toMatchObject({
        code: "cloud.unavailable",
      });

      const restarted = f.client();
      const recover = (authorize: () => Promise<void>, from = binding) =>
        retry === "restart sign-in"
          ? restarted.startSignIn(from, authorize)
          : restarted.returnSignIn(from, proof, authorize);
      if (retry === "retry callback")
        for (const other of [{ session: randomUUID() }, { tab: randomUUID() }])
          await expect(recover(f.authorize, { ...binding, ...other })).rejects.toMatchObject({
            code: "cloud.binding_conflict",
          });
      await expect(
        recover(async () => {
          if (f.requests.at(-1)?.[2] === "status") throw new AppError("setup.owner_required", {});
        }),
      ).rejects.toMatchObject({ code: "setup.owner_required" });
      await expect(recover(f.authorize)).resolves.toEqual(
        retry === "restart sign-in" ? {} : undefined,
      );
      expect(f.requests.map((request) => request[2])).toEqual([
        "start",
        "redeem",
        "status",
        "status",
      ]);
      await expect(
        restarted.setupAddressLookup(binding, undefined, f.authorize, new AbortController().signal),
      ).resolves.toEqual({ available: true });
      await expect(f.options.readVenueId()).resolves.toBeNull();
    } finally {
      await f.close();
    }
  },
);

it("lets the dashboard start its own sign-in if the installer left Cloud before returning", async () => {
  const f = await installedSignInFixture(true);
  try {
    await f.client().startSignIn({ ...f.binding, kind: "setup" }, f.authorize);
    const dashboard = f.restartAsPublished();
    const result = await dashboard.startSignIn(
      { tab: randomUUID(), session: randomUUID() },
      f.authorize,
    );
    expect(result.authorizationUrl).toContain("/login");
    expect(f.requests.map((request) => request[0])).toEqual([
      "waitron-cloud-pair-v5",
      "waitron-cloud-pair-v4",
    ]);
  } finally {
    await f.close();
  }
});

it.each([
  { failure: "expired before save", provisional: false, beforeSave: true },
  { failure: "expired after save", provisional: false, beforeSave: false },
  { failure: "signed out", provisional: true, beforeSave: false },
])("uses a fresh dashboard sign-in after setup $failure", async ({ provisional, beforeSave }) => {
  const f = await installedSignInFixture(true, provisional);
  try {
    if (provisional) f.joinExistingBusiness();
    const setup = f.client();
    const setupBinding = { ...f.binding, kind: "setup" as const };
    const original = new URL((await setup.startSignIn(setupBinding, f.authorize)).authorizationUrl!)
      .searchParams;
    await setup.returnSignIn(
      setupBinding,
      { requestId: original.get("request_id")!, state: original.get("state")!, code: f.code },
      f.authorize,
    );
    const invalidateCloudSignIn = () => {
      f.expire();
      if (!provisional) vi.setSystemTime(Date.now() + 600_001);
    };
    if (beforeSave) invalidateCloudSignIn();
    await setup.publishSetupSignIn(setupBinding, f.nodeId);
    if (provisional) await rememberSetupCloudEmail(f.stateDir);
    if (!beforeSave) invalidateCloudSignIn();
    const dashboard = f.restartAsPublished();
    if (provisional)
      await expect(dashboard.refresh()).rejects.toMatchObject({
        code: "cloud.request_unavailable",
      });

    const manager = { tab: randomUUID(), session: randomUUID() };
    const getReturn = async () => {
      const { authorizationUrl } = await dashboard.startSignIn(manager, f.authorize);
      const query = new URL(authorizationUrl!).searchParams;
      return { requestId: query.get("request_id")!, state: query.get("state")! };
    };
    const cancelled = await getReturn();
    await expect(
      dashboard.returnSignIn(manager, { ...cancelled, error: "access_denied" }, f.authorize),
    ).rejects.toMatchObject({ code: "cloud.request_unavailable" });
    const beforeLateReturn = f.requests.length;
    await expect(
      dashboard.returnSignIn(manager, { ...cancelled, code: f.code }, f.authorize),
    ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(f.requests).toHaveLength(beforeLateReturn);
    const resumed = await getReturn();
    expect(resumed.requestId).not.toBe(cancelled.requestId);
    expect(resumed.requestId).not.toBe(original.get("request_id"));
    await expect(
      dashboard.returnSignIn(
        { ...manager, session: randomUUID() },
        { ...resumed, code: f.code },
        f.authorize,
      ),
    ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(await f.options.readVenueId()).toBeNull();
    await f.restartAsPublished().returnSignIn(manager, { ...resumed, code: f.code }, f.authorize);

    const originalKey = f.requests[0]![4];
    const recovery = f.requests.filter((request) => request[3] === resumed.requestId);
    expect(recovery.map(([version, , action, , key]) => [version, action, key])).toEqual([
      ["waitron-cloud-pair-v5", "start", originalKey],
      ["waitron-cloud-pair-v5", "redeem", originalKey],
      ["waitron-cloud-pair-v5", "complete", originalKey],
    ]);
    expect((await dashboard.status()).registration?.installationId).toBe(f.installationId);
    expect(await f.options.readVenueId()).toBe(f.venueId);
    expect(await dashboard.emailRelayEnabled()).toBe(provisional);
    expect(await dashboard.paidEmailRelayEnabled()).toBe(provisional);
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it("finishes a still-current published setup sign-in when the dashboard connects", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup" as const };
    const { authorizationUrl } = await setup.startSignIn(binding, f.authorize);
    const query = new URL(authorizationUrl!).searchParams;
    await setup.returnSignIn(
      binding,
      { requestId: query.get("request_id")!, state: query.get("state")!, code: f.code },
      f.authorize,
    );
    await setup.publishSetupSignIn(binding, f.nodeId);
    const dashboard = f.restartAsPublished();

    const manager = { tab: randomUUID(), session: randomUUID() };
    await expect(dashboard.startSignIn(manager, f.authorize)).resolves.toEqual({});
    expect(f.requests.map((request) => request[2])).toEqual([
      "start",
      "redeem",
      "status",
      "complete",
    ]);
    expect(await f.options.readVenueId()).toBe(f.venueId);
  } finally {
    await f.close();
  }
});

it("reads the filed registration after a lost setup completion reply followed by expiry", async () => {
  const f = await installedSignInFixture(true, true);
  try {
    const setup = f.client();
    const binding = { ...f.binding, kind: "setup" as const };
    const { authorizationUrl } = await setup.startSignIn(binding, f.authorize);
    const query = new URL(authorizationUrl!).searchParams;
    await setup.returnSignIn(
      binding,
      { requestId: query.get("request_id")!, state: query.get("state")!, code: f.code },
      f.authorize,
    );
    await setup.publishSetupSignIn(binding, f.nodeId);
    const dashboard = f.restartAsPublished();
    f.loseComplete();
    await expect(dashboard.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    f.expire();
    vi.setSystemTime(Date.now() + 600_001);

    await expect(dashboard.startSignIn(f.binding, f.authorize)).resolves.toEqual({});
    expect(f.requests.map((request) => request[2])).toEqual([
      "start",
      "redeem",
      "status",
      "complete",
      "status",
    ]);
    expect((await dashboard.status()).registration?.installationId).toBe(f.installationId);
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it("shows a prepared Cloud sign-in key with no callback as unconfigured", async () => {
  const f = await installedSignInFixture();
  try {
    expect(await f.client(false).status()).toMatchObject({ configured: false });
    expect(await f.client().status()).toMatchObject({ sameTabSignIn: true });
  } finally {
    await f.close();
  }
});

it.each(["original tab", "new sign-in", "different box key"])(
  "checks the binding on return and handles lost completion from a %s",
  async (source) => {
    const f = await installedSignInFixture();
    try {
      const client = f.client();
      const { authorizationUrl } = await client.startSignIn(f.binding, f.authorize);
      const query = new URL(authorizationUrl!).searchParams;
      const proof = {
        requestId: query.get("request_id")!,
        state: query.get("state")!,
        code: f.code,
      };
      await expect(
        client.returnSignIn({ ...f.binding, tab: randomUUID() }, proof, f.authorize),
      ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
      await expect(
        client.returnSignIn({ ...f.binding, session: randomUUID() }, proof, f.authorize),
      ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
      expect(f.requests.map((values) => values[2])).toEqual(["start"]);
      f.loseComplete();
      await expect(client.returnSignIn(f.binding, proof, f.authorize)).rejects.toMatchObject({
        code: "cloud.unavailable",
      });
      expect(await f.options.readVenueId()).toBeNull();
      const resumed = f.client();
      const other = { tab: randomUUID(), session: randomUUID() };
      if (source === "different box key") {
        const path = join(f.stateDir, "cloud/connection.json");
        const saved = JSON.parse(await readFile(path, "utf8"));
        const key = generateKeyPairSync("ed25519");
        const publicKey = key.publicKey
          .export({ format: "der", type: "spki" })
          .toString("base64url");
        const privateKey = key.privateKey
          .export({ format: "der", type: "pkcs8" })
          .toString("base64url");
        await writeFile(path, JSON.stringify({ ...saved, publicKey, privateKey }));
        await expect(resumed.startSignIn(other, f.authorize)).rejects.toMatchObject({
          code: "cloud.binding_conflict",
        });
        expect(await f.options.readVenueId()).toBeNull();
        expect(f.requests.map((values) => values[2])).toEqual([
          "start",
          "redeem",
          "complete",
          "status",
        ]);
        return;
      }
      if (source === "original tab") await resumed.returnSignIn(f.binding, proof, f.authorize);
      else await expect(resumed.startSignIn(other, f.authorize)).resolves.toEqual({});
      expect((await resumed.status()).registration?.installationId).toBe(f.installationId);
      expect(await f.options.readVenueId()).toBe(f.venueId);
      expect(f.requests.map((values) => values[2])).toEqual([
        "start",
        "redeem",
        "complete",
        "status",
      ]);
      expect(f.requests[2]![7]).toEqual([
        "ES",
        "Bar Pepe",
        ["First", "", "28001", "Madrid", "Madrid"],
        "B-12345678",
        "Pepe SL",
      ]);
    } finally {
      await f.close();
    }
  },
);

it("allows a fresh local session to start again after Cloud says the old attempt expired", async () => {
  const f = await installedSignInFixture();
  try {
    const client = f.client();
    const { authorizationUrl } = await client.startSignIn(f.binding, f.authorize);
    const query = new URL(authorizationUrl!).searchParams;
    f.invalidProfile();
    await expect(
      client.returnSignIn(
        f.binding,
        {
          requestId: query.get("request_id")!,
          state: query.get("state")!,
          code: f.code,
        },
        f.authorize,
      ),
    ).rejects.toMatchObject({ code: "cloud.request_invalid" });
    const other = { tab: randomUUID(), session: randomUUID() };
    await expect(client.startSignIn(other, f.authorize)).rejects.toMatchObject({
      code: "cloud.binding_conflict",
    });
    expect(f.requests.map((values) => values[2])).toEqual(["start", "redeem"]);
    f.expire();
    vi.setSystemTime(Date.now() + 600_001);
    const retry = await client.startSignIn(other, f.authorize);
    expect(new URL(retry.authorizationUrl!).searchParams.get("request_id")).not.toBe(
      query.get("request_id"),
    );
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it("refuses a saved sign-in that was altered, sending Cloud nothing and leaving the file as it was", async () => {
  const f = await installedSignInFixture(true, false, true);
  try {
    const binding = { ...f.binding, kind: "setup" } as const;
    await f.client().startSignIn(binding, f.authorize, () => setupAdmin);
    const path = join(f.stateDir, "cloud/connection.json");
    const saved = JSON.parse(await readFile(path, "utf8"));
    const sent = f.requests.length;
    const other = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
    for (const change of [
      { origin: "https://other.example" },
      { publicKey: other.toString("base64url") },
      { setupOnly: "yes" },
      { remoteAccessEnabled: true },
    ]) {
      const altered = JSON.stringify({ ...saved, ...change });
      await writeFile(path, altered);
      await expect(
        f.client().startSignIn(binding, f.authorize, () => setupAdmin),
      ).rejects.toMatchObject({ code: "cloud.state_invalid" });
      expect(await readFile(path, "utf8")).toBe(altered);
    }
    expect(f.requests).toHaveLength(sent);
  } finally {
    await f.close();
  }
});

it("refuses a Cloud login URL with a different challenge", async () => {
  const f = await installedSignInFixture();
  try {
    f.wrongLogin();
    await expect(f.client().startSignIn(f.binding, f.authorize)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  } finally {
    await f.close();
  }
});

it.each(["Bar\uD800", "x".repeat(121)])(
  "refuses invalid venue text before sending completion",
  async (name) => {
    const f = await installedSignInFixture();
    try {
      const client = f.client();
      const { authorizationUrl } = await client.startSignIn(f.binding, f.authorize);
      const query = new URL(authorizationUrl!).searchParams;
      f.invalidProfile(name);
      await expect(
        client.returnSignIn(
          f.binding,
          {
            requestId: query.get("request_id")!,
            state: query.get("state")!,
            code: f.code,
          },
          f.authorize,
        ),
      ).rejects.toMatchObject({ code: "cloud.request_invalid" });
      expect(await f.options.readVenueId()).toBeNull();
      expect(f.requests.map((values) => values[2])).toEqual(["start", "redeem"]);
      f.correctProfile();
      await expect(f.client().startSignIn(f.binding, f.authorize)).resolves.toEqual({});
      expect(await f.options.readVenueId()).toBe(f.venueId);
      expect(f.requests[3]![7]).toEqual([
        "ES",
        "Bar Pepe",
        ["First", "", "28001", "Madrid", "Madrid"],
        "B-12345678",
        "Pepe SL",
      ]);
    } finally {
      await f.close();
    }
  },
);
