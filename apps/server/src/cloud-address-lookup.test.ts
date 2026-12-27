import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { TLSSocket } from "node:tls";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { hashSessionToken } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { cloudFixture } from "../test/cloud-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
import { mountSetupCloudSignIn } from "./setup-cloud-sign-in.js";

const origin = "https://box.test";
const route = origin + "/setup-api/cloud/sign-in/address-lookup";
const address = "Calle Mayor 1, Madrid";
const placeId = "ChIJ_synthetic-1";
const fields = {
  addressLine1: "Calle Mayor 1",
  addressLine2: null,
  postalCode: "28013",
  city: "Madrid",
  province: "Madrid",
  countryCode: "ES",
};

function gate(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function addressFixture(
  candidates: { text: string; placeId?: string }[] = [{ text: address }, { text: "a".repeat(300) }],
) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const key = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  const tab = randomUUID();
  const session = randomBytes(32).toString("base64url");
  const workflowId = randomUUID();
  const calls: unknown[][] = [];
  let refusal: { status: number; error: string } | undefined;
  let cloudEmail: "on" | "off" | "lost" = "on";
  const renewalRequested = gate();
  const releaseRenewal = gate();
  let holdRenewal = false;
  const cloud = await cloudFixture(async (values, _saved, req, res, sent) => {
    calls.push(values);
    expect(req.url).toBe("/api/installations/" + values[2]);
    expect(req.headers.origin).toBeUndefined();
    expect(Object.keys(sent).sort()).toEqual(["payload", "signature"]);
    expect(values[3]).toBe(cloud.installationId);
    if (values[2] === "renew") {
      renewalRequested.resolve();
      if (holdRenewal) {
        holdRenewal = false;
        await releaseRenewal.promise;
      }
      const now = Date.now();
      const until = now + 3600000;
      const payload = Buffer.from(
        JSON.stringify([
          "waitron-cloud-access-v1",
          cloud.options.origin,
          "a".repeat(43),
          randomUUID(),
          cloud.installationId,
          cloud.venueId,
          "test",
          key,
          now,
          until,
          "control",
        ]),
      ).toString("base64url");
      res.end(
        JSON.stringify({
          ...view(now, until),
          lease: { payload, signature: "A".repeat(86) },
        }),
      );
      return;
    }
    const body = JSON.parse(String(values[7]));
    if (values[2] === "configuration") {
      if (cloudEmail === "lost") {
        req.socket.destroy();
        return;
      }
      const grant = {
        id: randomUUID(),
        revision: 1,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        enabled: true,
        paid: true,
      };
      res.end(
        JSON.stringify({
          ...view(Date.now(), Date.now() + 3600000),
          emailRelay: { version: 1, grant: cloudEmail === "on" ? grant : null },
        }),
      );
      return;
    }
    if (refusal) {
      res.writeHead(refusal.status);
      res.end(JSON.stringify({ error: refusal.error }));
      return;
    }
    res.end(
      JSON.stringify({
        workflowId,
        provider: "google",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        ...(body.kind === "suggest" ? { candidates } : { fields }),
      }),
    );
  });
  const registration = {
    installationId: cloud.installationId,
    venueId: cloud.venueId,
    organisationId: cloud.organisationId,
    legalBusinessId: cloud.legalBusinessId,
  };
  const view = (now: number, until: number) => ({
    ...registration,
    revision: 1,
    environment: "test",
    revokedAt: null,
    lastContactAt: new Date(now).toISOString(),
    leaseExpiresAt: new Date(until).toISOString(),
    services: ["continuous_backup", "remote_access", "retained_snapshots"].map((service) => ({
      service,
      state: "unconfigured",
      health: "unknown",
      failure: null,
      configuration: {},
      observedAt: null,
    })),
  });
  const file = join(cloud.stateDir, "cloud", "connection.json");
  const attempt = {
    kind: "setup",
    phase: "account_bound",
    tab,
    session: hashSessionToken(session),
    requestId: randomUUID(),
    state: randomBytes(32).toString("base64url"),
    verifier: randomBytes(32).toString("base64url"),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    provisionalRegistration: registration,
    emailRelayEnabled: undefined as true | undefined,
    publishedNodeId: undefined as string | undefined,
  };
  const save = (patch: Partial<typeof attempt>) =>
    writeFile(
      file,
      JSON.stringify({
        version: 4,
        origin: cloud.options.origin,
        publicKey: key,
        privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64url"),
        attempt: { ...attempt, ...patch },
      }),
      { mode: 0o600 },
    );
  await mkdir(join(cloud.stateDir, "cloud"));
  await save({});
  const app = new Hono();
  const socket = new TLSSocket(new Socket());
  const connection = createCloudConnection({
    ...cloud.options,
    managementOrigin: origin,
    signIn: {
      setup: true,
      callback: origin + "/cloud/pairing/callback",
      readProfile: async () => {
        throw new Error("venue is unset");
      },
    },
    readVenueId: async () => {
      throw new Error("venue is unset");
    },
  });
  mountSetupCloudSignIn(
    app,
    { origin, connection },
    async () => {},
    () => {
      throw new Error("no administrator preparation on an address read");
    },
    () => {},
  );
  return {
    calls,
    file,
    save,
    workflowId,
    refuse: (status: number, error = "rate_limited") => {
      refusal = { status, error };
    },
    recover: () => {
      refusal = undefined;
    },
    answerEmail: (answer: typeof cloudEmail) => {
      cloudEmail = answer;
    },
    holdRenewal() {
      holdRenewal = true;
      return { requested: renewalRequested.promise, release: releaseRenewal.resolve };
    },
    publish: (nodeId: string, cloudEmail?: true) =>
      connection.publishSetupSignIn({ kind: "setup", tab, session }, nodeId, cloudEmail),
    post: (
      operation: object,
      headers: Record<string, string> = {},
      signal?: AbortSignal,
      endpoint = route,
    ) =>
      app.request(
        endpoint,
        {
          method: "POST",
          signal,
          headers: {
            origin,
            "content-type": "application/json",
            cookie: "__Host-waitron-setup-cloud=" + session,
            ...headers,
          },
          body: JSON.stringify({ tab, ...operation }),
        },
        { incoming: { socket } },
      ),
    close: async () => {
      socket.destroy();
      await cloud.close();
    },
  };
}

it("reports the saved Cloud email status without asking Cloud or changing the attempt", async () => {
  const f = await addressFixture();
  const post = (body = {}, headers = {}) =>
    f.post(body, headers, undefined, origin + "/setup-api/cloud/sign-in/staff-email");
  try {
    const before = await readFile(f.file, "utf8");
    const eligible = await post();
    expect(eligible.status).toBe(200);
    expect(await eligible.json()).toEqual({ status: "available" });

    const wrongTab = await post({ tab: randomUUID() });
    expect(wrongTab.status).toBe(409);
    expect(await wrongTab.json()).toMatchObject({ error: { code: "cloud.binding_conflict" } });

    const unexpectedField = await post({ available: true });
    expect(unexpectedField.status).toBe(400);
    expect(await unexpectedField.json()).toMatchObject({
      error: { code: "cloud.request_invalid" },
    });

    const missingCookie = await post({}, { cookie: "" });
    expect(missingCookie.status).toBe(403);
    expect(await missingCookie.json()).toMatchObject({ error: { code: "setup.owner_required" } });
    expect(await readFile(f.file, "utf8")).toBe(before);

    await f.save({ provisionalRegistration: undefined });
    expect(await (await post()).json()).toEqual({ status: "unavailable" });

    await f.save({ expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(await (await post()).json()).toEqual({ status: "expired" });
    expect(f.calls).toEqual([]);
  } finally {
    await f.close();
  }
});

it("uses one provisional lease for suggestions and validation without writing a venue or address", async () => {
  const f = await addressFixture();
  try {
    const before = await readFile(f.file, "utf8");
    const status = await f.post({ kind: "available" });
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ available: true });
    const suggest = {
      kind: "suggest",
      workflowId: f.workflowId,
      query: "Calle Mayor",
      language: "en",
    };
    const validate = { kind: "validate", workflowId: f.workflowId, selectedText: address };
    expect(await (await f.post(suggest)).json()).toEqual({ candidates: [{ text: address }] });
    expect(await (await f.post(validate)).json()).toEqual({ fields });
    expect(f.calls.map((call) => call[2])).toEqual(["renew", "address-lookup", "address-lookup"]);
    expect(f.calls[1]?.[6]).toBe(f.calls[2]?.[6]);
    expect(f.calls[1]?.[4]).not.toBe(f.calls[2]?.[4]);
    expect(f.calls.slice(1).map((call) => JSON.parse(String(call[7])))).toEqual([
      { version: 1, ...suggest },
      { version: 1, ...validate },
    ]);
    expect(await readFile(f.file, "utf8")).toBe(before);
  } finally {
    await f.close();
  }
});

it("preserves usable place IDs and signs the selected place for Cloud", async () => {
  const f = await addressFixture([
    { text: address, placeId },
    { text: "Calle Mayor 3, Madrid", placeId: "invalid id" },
  ]);
  try {
    const suggest = { ...registeredSearch(), workflowId: f.workflowId };
    const validate = { kind: "validate", workflowId: f.workflowId, selectedPlaceId: placeId };
    expect(await (await f.post(suggest)).json()).toEqual({
      candidates: [{ text: address, placeId }, { text: "Calle Mayor 3, Madrid" }],
    });
    expect(await (await f.post(validate)).json()).toEqual({ fields });
    expect(JSON.parse(String(f.calls.at(-1)?.[7]))).toEqual({ version: 1, ...validate });
    for (const input of [
      { ...validate, selectedText: address },
      { ...validate, selectedPlaceId: "invalid id" },
    ]) {
      expect(await (await f.post(input)).json()).toEqual({
        error: { code: "cloud.request_invalid", params: {} },
      });
    }
    expect(f.calls).toHaveLength(3);
  } finally {
    await f.close();
  }
});

it("records the saved venue while a search still waits for Cloud to renew its lease", async () => {
  const f = await addressFixture();
  const held = f.holdRenewal();
  const lookup = f.post({
    kind: "suggest",
    workflowId: f.workflowId,
    query: "Calle Mayor",
    language: "es",
  });
  try {
    await held.requested;
    const nodeId = randomUUID();
    await f.publish(nodeId);
    expect(JSON.parse(await readFile(f.file, "utf8")).attempt.publishedNodeId).toBe(nodeId);
    held.release();
    expect((await lookup).status).toBe(409);
    expect(f.calls.map((call) => call[2])).toEqual(["renew"]);
  } finally {
    held.release();
    await lookup;
    await f.close();
  }
});

it("confirms Cloud email while an address search waits for its own lease", async () => {
  const f = await addressFixture();
  const held = f.holdRenewal();
  const lookup = f.post({
    kind: "suggest",
    workflowId: f.workflowId,
    query: "Calle Mayor",
    language: "es",
  });
  try {
    await held.requested;
    const nodeId = randomUUID();
    expect(await f.publish(nodeId, true)).toBe(true);
    expect(JSON.parse(await readFile(f.file, "utf8")).attempt).toMatchObject({
      publishedNodeId: nodeId,
      emailRelayEnabled: true,
    });
    held.release();
    expect((await lookup).status).toBe(409);
    expect(f.calls.map((call) => call[2])).toEqual(["renew", "renew", "configuration"]);
    expect(f.calls[1]?.[4]).not.toBe(f.calls[0]?.[4]);
    expect(JSON.parse(String(f.calls[2]?.[7]))).toEqual({
      servicesVersion: 2,
      managementOrigin: origin,
    });
  } finally {
    held.release();
    await lookup;
    await f.close();
  }
}, 15_000);

it.each(["off", "lost"] as const)(
  "publishes the venue without claiming Cloud email when Cloud's answer is %s",
  async (answer) => {
    const f = await addressFixture();
    f.answerEmail(answer);
    try {
      const nodeId = randomUUID();
      expect(await f.publish(nodeId, true)).toBe(false);
      const { attempt } = JSON.parse(await readFile(f.file, "utf8"));
      expect(attempt.publishedNodeId).toBe(nodeId);
      expect(attempt).not.toHaveProperty("emailRelayEnabled");
      expect(f.calls.map((call) => call[2])).toEqual(["renew", "configuration"]);
    } finally {
      await f.close();
    }
  },
);

it("keeps manual entry for a Cloud refusal and never calls Cloud for another setup binding", async () => {
  const f = await addressFixture();
  try {
    const suggest = {
      kind: "suggest",
      workflowId: f.workflowId,
      query: "Calle Mayor",
      language: "es",
    };
    expect((await f.post(suggest, { cookie: "" })).status).toBe(403);
    expect((await f.post(suggest, { origin: "https://other.test" })).status).toBe(403);
    expect((await f.post({ ...suggest, tab: randomUUID() })).status).toBe(409);
    await f.save({ expiresAt: new Date(0).toISOString() });
    expect((await f.post(suggest)).status).toBe(409);
    await f.save({ provisionalRegistration: undefined });
    expect(await (await f.post({ kind: "available" })).json()).toEqual({ available: false });
    expect((await f.post(suggest)).status).toBe(409);
    expect(f.calls).toEqual([]);
    await f.save({
      provisionalRegistration: undefined,
      publishedNodeId: randomUUID(),
      emailRelayEnabled: true,
    });
    const invalid = await f.post({ kind: "available" });
    expect(invalid.status).toBe(409);
    expect(await invalid.json()).toEqual({ error: { code: "cloud.state_invalid", params: {} } });

    await f.save({});
    const cancelled = await f.post(suggest, {}, AbortSignal.abort());
    expect(cancelled.status).toBe(503);
    expect(await cancelled.json()).toEqual({ error: { code: "cloud.unavailable", params: {} } });
    expect(f.calls).toEqual([]);
    f.refuse(429);
    const refused = await f.post(suggest);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: { code: "cloud.unavailable", params: {} } });
    expect(f.calls.map((call) => call[2])).toEqual(["renew", "address-lookup"]);
  } finally {
    await f.close();
  }
});

it("asks Cloud for availability on each opening and recognises an expired search", async () => {
  let availableStatus = 503;
  const f = await installationFixture(undefined, {
    addressLookup: async (values, _saved, _req, res) => {
      const { kind } = JSON.parse(String(values[7]));
      if (kind === "available") {
        res.writeHead(availableStatus);
        res.end(availableStatus === 503 ? '{"error":"temporarily_unavailable"}' : "{}");
      } else {
        res.writeHead(410);
        res.end('{"error":"expired"}');
      }
    },
  });
  try {
    const lookup = (
      operation:
        | { kind: "available" }
        | { kind: "suggest"; workflowId: string; query: string; language: "en" },
    ) => f.client.addressLookup(operation, async () => {}, new AbortController().signal);
    await expect(lookup({ kind: "available" })).resolves.toEqual({ available: false });
    availableStatus = 201;
    await expect(lookup({ kind: "available" })).resolves.toEqual({ available: false });
    availableStatus = 200;
    await expect(lookup({ kind: "available" })).resolves.toEqual({ available: true });
    const suggest = {
      kind: "suggest",
      workflowId: randomUUID(),
      query: "Main Street",
      language: "en",
    } as const;
    await expect(lookup(suggest)).rejects.toMatchObject({ code: "cloud.address_lookup_expired" });
    const calls = f.requests.filter((call) => call[2] === "address-lookup");
    expect(calls.map((call) => JSON.parse(String(call[7])))).toEqual([
      { version: 1, kind: "available" },
      { version: 1, kind: "available" },
      { version: 1, kind: "available" },
      { version: 1, ...suggest },
    ]);
    expect(new Set(calls.map((call) => call[4])).size).toBe(4);
  } finally {
    await f.close();
  }
});

const registeredSearch = () =>
  ({ kind: "suggest", workflowId: randomUUID(), query: "Main Street", language: "en" }) as const;

it.each(["before sending", "before returning"])(
  "rechecks permission %s an address search",
  async (when) => {
    const operation = registeredSearch();
    const f = await installationFixture(undefined, {
      addressLookup: async (_values, _saved, _req, res) => {
        res.end(
          JSON.stringify({ provider: "google", workflowId: operation.workflowId, candidates: [] }),
        );
      },
    });
    try {
      const authorize = vi.fn(async () => {});
      if (when === "before returning") authorize.mockResolvedValueOnce(undefined);
      authorize.mockRejectedValueOnce(
        new AppError("authorization.not_permitted", { permission: "venue.configure" }),
      );
      await expect(
        f.client.addressLookup(operation, authorize, new AbortController().signal),
      ).rejects.toMatchObject({ code: "authorization.not_permitted" });
      expect(
        f.requests
          .map((request) => request[2])
          .filter((kind) => kind === "renew" || kind === "address-lookup"),
      ).toEqual(when === "before sending" ? ["renew"] : ["renew", "address-lookup"]);
    } finally {
      await f.close();
    }
  },
);

it("discards the Cloud reply after the box's registration changes", async () => {
  const operation = registeredSearch();
  const f = await installationFixture(undefined, {
    addressLookup: async (_values, _saved, _req, res) => {
      const file = join(f.stateDir, "cloud/connection.json");
      const state = JSON.parse(await readFile(file, "utf8"));
      state.view.registration.installationId = randomUUID();
      delete state.lifecycle;
      await writeFile(file, JSON.stringify(state));
      res.end(
        JSON.stringify({ provider: "google", workflowId: operation.workflowId, candidates: [] }),
      );
    },
  });
  try {
    await expect(
      f.client.addressLookup(operation, async () => {}, new AbortController().signal),
    ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
  } finally {
    await f.close();
  }
});

it("ends the Cloud exchange when the caller aborts", async () => {
  const controller = new AbortController();
  const disconnected = gate();
  const operation = registeredSearch();
  const f = await installationFixture(undefined, {
    addressLookup: async (_values, _saved, _req, res) => {
      res.once("close", disconnected.resolve);
      controller.abort();
    },
  });
  try {
    await expect(
      f.client.addressLookup(operation, async () => {}, controller.signal),
    ).rejects.toMatchObject({ code: "cloud.unavailable" });
    await disconnected.promise;
  } finally {
    await f.close();
  }
}, 6000);

it.each([
  {
    status: 401,
    error: "invalid_proof",
    next: 200,
    calls: ["renew", "address-lookup", "renew", "address-lookup"],
  },
  { status: 403, error: "revoked", next: 409, calls: ["renew", "address-lookup"] },
])(
  "handles a provisional address lease refused as $error",
  async ({ status, error, next, calls }) => {
    const f = await addressFixture();
    try {
      const search = { ...registeredSearch(), workflowId: f.workflowId };
      f.refuse(status, error);
      const refused = await f.post(search);
      expect(refused.status).toBe(503);
      expect(await refused.json()).toEqual({ error: { code: "cloud.unavailable", params: {} } });

      f.recover();
      const nextSearch = await f.post(search);
      expect(nextSearch.status).toBe(next);
      expect(await nextSearch.json()).toEqual(
        error === "revoked"
          ? { error: { code: "cloud.not_configured", params: {} } }
          : { candidates: [{ text: address }] },
      );
      expect(f.calls.map((call) => call[2])).toEqual(calls);
    } finally {
      await f.close();
    }
  },
);

it("accepts only the matching, complete Cloud validation reply", async () => {
  const workflowId = randomUUID();
  const valid = { provider: "google", workflowId, fields };
  let reply: unknown = valid;
  const f = await installationFixture(undefined, {
    addressLookup: async (_values, _saved, _req, res) => {
      res.end(JSON.stringify(reply));
    },
  });
  try {
    const suggest = { ...registeredSearch(), workflowId };
    reply = { provider: "google", workflowId, candidates: [{ text: address, placeId }] };
    await expect(
      f.client.addressLookup(suggest, async () => {}, new AbortController().signal),
    ).resolves.toEqual({ candidates: [{ text: address }] });
    reply = valid;
    const validate = () =>
      f.client.addressLookup(
        { kind: "validate", workflowId, selectedText: address },
        async () => {},
        new AbortController().signal,
      );
    await expect(validate()).resolves.toEqual({ fields });
    for (const invalid of [
      { ...valid, workflowId: randomUUID() },
      { ...valid, provider: "other" },
      { ...valid, fields: { ...fields, countryCode: "PT" } },
      { ...valid, fields: { ...fields, postalCode: 28013 } },
      { ...valid, fields: { ...fields, addressLine1: null } },
      { ...valid, fields: { ...fields, addressLine2: 4 } },
      { ...valid, fields: { ...fields, city: null } },
      { ...valid, fields: { ...fields, province: null } },
    ]) {
      reply = invalid;
      await expect(validate()).rejects.toMatchObject({ code: "cloud.unavailable" });
    }
    reply = valid;
    await expect(validate()).resolves.toEqual({ fields });
  } finally {
    await f.close();
  }
});
