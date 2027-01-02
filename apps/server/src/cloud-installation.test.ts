import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";
it("persists renewal intent, resumes a lost response after restart, and keeps credentials out of status", async () => {
  const f = await installationFixture();
  try {
    f.lose();
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.lifecycle.pending.action).toBe("renew");
    const restarted = createCloudConnection(f.options),
      status = await restarted.refresh();
    expect(status.installation?.state).toBe("active");
    expect(f.requests[0]![4]).toBe(f.requests[1]![4]);
    for (const secret of [saved.privateKey, "signature", "adapter-only", "payload"])
      expect(JSON.stringify(status)).not.toContain(secret);
    expect((await restarted.status()).installation?.leaseExpiresAt).toBeTruthy();
    await restarted.refresh();
    expect(f.requests.at(-1)![2]).toBe("configuration");
  } finally {
    await f.close();
  }
});
it("keeps the Demo deadline when a later installation reply omits it", async () => {
  const f = await installationFixture();
  const deadline = new Date(Date.now() + 86_400_000).toISOString();
  const path = join(f.stateDir, "cloud/connection.json");
  try {
    f.patch({ demoExpiresAt: deadline });
    expect((await f.client.refresh()).installation?.state).toBe("active");
    f.patch({});
    await createCloudConnection(f.options).refresh();
    const saved = JSON.parse(await readFile(path, "utf8"));
    expect(saved.lifecycle.view.demoExpiresAt).toBe(deadline);
  } finally {
    await f.close();
  }
});

it.each([
  ["test", "2099-01-01T10:00:00+01:00"],
  ["test", "2099-02-31T09:00:00.000Z"],
  ["production", "2099-01-01T09:00:00.000Z"],
] as const)(
  "refuses a %s installation's invalid Demo deadline %s",
  async (environment, deadline) => {
    const f = await installationFixture(undefined, { environment });
    try {
      f.patch({ demoExpiresAt: deadline });
      await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    } finally {
      await f.close();
    }
  },
);

it("shows Demo expiry after restart and retires a pending renewal at the deadline", async () => {
  const f = await installationFixture();
  const path = join(f.stateDir, "cloud/connection.json");
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    await f.client.refresh();
    clock.mockReturnValue(now + 55 * 60_000);
    f.lose();
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    const saved = JSON.parse(await readFile(path, "utf8"));
    expect(saved.lifecycle.pending.action).toBe("renew");
    saved.lifecycle.view.demoExpiresAt = new Date(now + 60 * 60_000).toISOString();
    await writeFile(path, JSON.stringify(saved));
    clock.mockReturnValue(now + 60 * 60_000);
    const restarted = createCloudConnection(f.options);
    const requests = f.requests.length;
    const status = await restarted.status();
    expect(status.installation).toMatchObject({ state: "revoked", demoExpired: true });
    expect(status.accountUrl).toBeUndefined();
    expect((await restarted.refresh()).installation?.state).toBe("revoked");
    expect(f.requests).toHaveLength(requests);
    const retired = JSON.parse(await readFile(path, "utf8"));
    expect(retired.lifecycle.revoked).toBe(true);
    expect(retired.lifecycle.pending).toBeUndefined();
    expect(retired.lifecycle.lease).toBeUndefined();
  } finally {
    clock.mockRestore();
    await f.close();
  }
});

it("signs {} as the body of renew and revoke, and the version-2 body of configuration", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    await f.client.revoke(async () => {});
    expect(f.requests.map((v) => [v[2], v[7]])).toEqual([
      ["renew", "{}"],
      ["configuration", '{"servicesVersion":2}'],
      ["revoke", "{}"],
    ]);
  } finally {
    await f.close();
  }
});
it("leaves an empty management origin out of the regular refresh", async () => {
  const f = await installationFixture();
  try {
    await createCloudConnection({ ...f.options, managementOrigin: "" }).refresh();
    expect(f.requests.at(-1)!.slice(2, 3)).toEqual(["configuration"]);
    expect(f.requests.at(-1)![7]).toBe('{"servicesVersion":2}');
  } finally {
    await f.close();
  }
});
it.each(["replay", "removed", "cloud disabled", "production", "access turned off"] as const)(
  "renews the saved emergency nomination for %s",
  async (scenario) => {
    const f = await installationFixture(undefined, {
      ...(scenario === "production" ? { environment: "production" as const } : {}),
      remoteAccess: () => ({ state: "ready", configuration: {} }),
      declineEmergencySpare: scenario === "cloud disabled",
    });
    const path = join(f.stateDir, "cloud/connection.json");
    const key = () =>
      generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
    const spare = {
      sourceNodeId: randomUUID(),
      nodeId: randomUUID(),
      localPublicKey: key().toString("base64"),
      cloudPublicKey: key().toString("base64url"),
      tunnelPublicKey: randomBytes(32).toString("base64"),
    };
    let paired = true;
    const options = { ...f.options, validateEmergencySpare: async () => paired };
    const renewals = () => f.requests.filter((v) => v[2] === "renew").slice(1);
    try {
      await f.client.refresh();
      const saved = JSON.parse(await readFile(path, "utf8"));
      await writeFile(
        path,
        JSON.stringify({
          ...saved,
          remoteAccessEnabled: scenario !== "access turned off",
          emergencySpare: spare,
        }),
      );
      const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 55 * 60000);
      if (scenario === "removed" || scenario === "replay") {
        f.lose();
        await expect(createCloudConnection(options).refresh()).rejects.toMatchObject({
          code: "cloud.unavailable",
        });
        paired = scenario === "replay";
      }
      try {
        await createCloudConnection(options).refresh();
      } finally {
        clock.mockRestore();
      }
      const named = JSON.stringify({ emergencySpare: spare });
      expect(renewals().map((request) => request[7])).toEqual(
        scenario === "production"
          ? [named]
          : scenario === "access turned off"
            ? ["{}"]
            : [named, scenario === "replay" ? named : "{}"],
      );
      if (renewals().length > 1)
        expect(renewals()[0]![4] === renewals()[1]![4]).toBe(scenario === "replay");
    } finally {
      vi.restoreAllMocks();
      await f.close();
    }
  },
);

it("refuses cross-installation replies and preserves the last configuration on outage", async () => {
  const f = await installationFixture();
  try {
    const first = await f.client.refresh();
    f.patch({ installationId: randomUUID() });
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await f.client.status()).installation?.state).toBe("unavailable");
    expect((await f.client.status()).installation?.services).toEqual(first.installation?.services);
    f.patch({});
    await f.client.refresh();
    f.offline();
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await f.client.status()).installation?.state).toBe("unavailable");
    f.online();
    await f.client.refresh();
    f.revoke();
    expect((await f.client.refresh()).installation?.state).toBe("revoked");
    const requests = f.requests.length;
    await createCloudConnection(f.options).refresh();
    expect(f.requests).toHaveLength(requests);
  } finally {
    await f.close();
  }
});
it("drops the retired lease and replays the signed request after a failed chart write", async () => {
  const f = await installationFixture();
  const emergencyChart = Buffer.from("signed chart bytes").toString("base64url");
  const applied: unknown[] = [];
  const options = {
    ...f.options,
    onEmergencyChart: async (chart: unknown) => {
      applied.push(chart);
      if (applied.length === 1) throw new Error("could not write chart");
      return true;
    },
  };
  try {
    await f.client.refresh();
    f.revoke(emergencyChart);
    await expect(createCloudConnection(options).refresh()).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const first = f.requests.at(-1)!;
    expect(first[2]).toBe("configuration");
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.lifecycle.lease).toBeUndefined();
    const restarted = createCloudConnection(options);
    const status = (await restarted.refresh()).installation;
    expect(status?.state).toBe("revoked");
    expect(status?.emergencyChartUnconfirmed).toBeUndefined();
    expect(f.requests.at(-1)![4]).toBe(first[4]);
    expect(applied).toEqual([emergencyChart, emergencyChart]);
    const count = f.requests.length;
    expect((await restarted.refresh()).installation?.state).toBe("revoked");
    expect(f.requests).toHaveLength(count);
  } finally {
    await f.close();
  }
});

it.each([
  [undefined, [], undefined],
  ["applied", ["applied"], undefined],
  ["refused", ["refused"], true],
])(
  "settles production revocation by judging the list Cloud sent (%s)",
  async (sent, judged, unconfirmed) => {
    const f = await installationFixture(undefined, { environment: "production" });
    try {
      f.revoke(sent);
      const seen: unknown[] = [];
      const client = createCloudConnection({
        ...f.options,
        onEmergencyChart: async (chart) => {
          seen.push(chart);
          return chart === "applied";
        },
      });
      const status = (await client.refresh()).installation;
      expect(status?.state).toBe("revoked");
      expect(seen).toEqual(judged);
      expect(status?.emergencyChartUnconfirmed).toBe(unconfirmed);
    } finally {
      await f.close();
    }
  },
);

it("revocation requires live authorization, survives a lost reply, and is never silently reversed", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    await expect(
      f.client.revoke(async () => {
        throw new Error("expired");
      }),
    ).rejects.toThrow("expired");
    expect(f.requests.some((v) => v[2] === "revoke")).toBe(false);
    f.lose();
    await expect(f.client.revoke(async () => {})).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const restarted = createCloudConnection(f.options);
    expect((await restarted.refresh()).installation?.state).toBe("revoked");
    expect(f.requests.at(-1)![4]).toBe(f.requests.at(-2)![4]);
    expect((await restarted.start(true)).installation?.state).toBe("revoked");
  } finally {
    await f.close();
  }
});
it("finishes a pending stop instead of reporting an observation", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    f.lose();
    await expect(f.client.revoke(async () => {})).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const restarted = createCloudConnection(f.options);
    const report = () =>
      restarted.report([{ service: "remote_access", health: "healthy", failure: null }]);
    const before = f.requests.length;

    expect((await report()).installation?.state).toBe("revoked");
    expect((await report()).installation?.state).toBe("revoked");
    expect(f.requests.slice(before).map((request) => request[2])).toEqual(["revoke"]);
  } finally {
    await f.close();
  }
});
it("rejects malformed cached lifecycle state and changed lease bindings without saving authority", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    const path = join(f.stateDir, "cloud/connection.json"),
      text = await readFile(path, "utf8"),
      saved = JSON.parse(text);
    for (const change of [
      { lease: { payload: "bad", signature: "bad" } },
      { lease: { ...saved.lifecycle.lease, payload: `${saved.lifecycle.lease.payload}=` } },
      { lease: { ...saved.lifecycle.lease, payload: "W10" } },
      { revoked: "yes" },
      { pending: { action: "renew", operationId: "bad", body: "{}", lease: "" } },
      { pending: { action: ["renew"], operationId: randomUUID(), body: "{}", lease: "" } },
      { view: { ...saved.lifecycle.view, venueId: randomUUID() } },
    ]) {
      await writeFile(
        path,
        JSON.stringify({ ...saved, lifecycle: { ...saved.lifecycle, ...change } }),
      );
      await expect(f.client.status()).rejects.toMatchObject({ code: "cloud.state_invalid" });
    }
    await writeFile(path, text);
  } finally {
    await f.close();
  }
});
it("names a spare source unless access was turned on and later off, and forgets only the spare that stopped nominating", async () => {
  let remoteAccess: "unconfigured" | "ready" = "unconfigured";
  const f = await installationFixture(undefined, {
    remoteAccess: () => ({ state: remoteAccess, configuration: {} }),
  });
  const path = join(f.stateDir, "cloud/connection.json");
  const key = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
  const spare = {
    sourceNodeId: randomUUID(),
    nodeId: randomUUID(),
    localPublicKey: key.toString("base64"),
    cloudPublicKey: key.toString("base64url"),
    tunnelPublicKey: randomBytes(32).toString("base64"),
  };
  const client = createCloudConnection({ ...f.options, validateEmergencySpare: async () => true });
  const saved = async () => JSON.parse(await readFile(path, "utf8"));
  try {
    await f.client.refresh();
    const { installationId, venueId } = (await saved()).view.registration;
    const source = { origin: f.options.origin, venueId, sourceInstallationId: installationId };
    expect(await client.emergencySpareSource()).toEqual(source);
    await writeFile(
      path,
      JSON.stringify({ ...(await saved()), remoteAccessEnabled: false, emergencySpare: spare }),
    );
    expect(await client.emergencySpareSource()).toEqual(source);
    expect(await client.plannedHandoverSource()).toMatchObject(source);
    const binding = { ...source, sourceNodeId: spare.sourceNodeId };
    await client.rememberEmergencySpare({ ...binding, nodeId: randomUUID() }, undefined);
    expect((await saved()).emergencySpare).toEqual(spare);
    await client.rememberEmergencySpare({ ...binding, nodeId: spare.nodeId }, undefined);
    expect(await saved()).not.toHaveProperty("emergencySpare");
    remoteAccess = "ready";
    await client.refresh();
    expect(await client.emergencySpareSource()).toBeUndefined();
    expect(await client.plannedHandoverSource()).toBeUndefined();
    await client.setRemoteAccess(true, async () => {});
    expect(await client.emergencySpareSource()).toEqual(source);
    expect(await client.plannedHandoverSource()).toMatchObject(source);
    f.revoke();
    await client.refresh();
    expect(await client.emergencySpareSource()).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("tells Cloud at once, without waiting for it, when turning access off or on withdraws or names the spare", async () => {
  const f = await installationFixture(undefined, {
    remoteAccess: () => ({ state: "ready", configuration: {} }),
  });
  const path = join(f.stateDir, "cloud/connection.json");
  const key = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
  const emergencySpare = {
    sourceNodeId: randomUUID(),
    nodeId: randomUUID(),
    localPublicKey: key.toString("base64"),
    cloudPublicKey: key.toString("base64url"),
    tunnelPublicKey: randomBytes(32).toString("base64"),
  };
  const client = createCloudConnection({
    ...f.options,
    nodeId: emergencySpare.sourceNodeId,
    validateEmergencySpare: async () => true,
  });
  const saved = async () => JSON.parse(await readFile(path, "utf8"));
  const sent = () => f.requests.map((request) => [request[2], request[7]]);
  const named = ["renew", JSON.stringify({ emergencySpare })];
  const withdrawn = ["renew", "{}"];
  const idle = () =>
    vi.waitFor(async () => expect((await saved()).lifecycle).not.toHaveProperty("pending"));
  try {
    await f.client.refresh();
    const state = await saved();
    delete state.lifecycle.lease;
    await writeFile(path, JSON.stringify({ ...state, emergencySpare }));
    f.requests.length = 0;
    await client.refresh();
    expect(sent().filter(([action]) => action === "renew")).toEqual([named]);
    f.requests.length = 0;

    await client.setRemoteAccess(true, async () => {});
    await client.setOutsideDashboard(false, async () => {});
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    f.delay(() => held);
    await client.setRemoteAccess(false, async () => {});
    expect(await saved()).toMatchObject({ remoteAccessEnabled: false });
    await vi.waitFor(() => expect(sent()).toEqual([withdrawn]));
    answer();
    await idle();

    await client.setRemoteAccess(false, async () => {});
    expect(sent()).toEqual([withdrawn]);
    await client.setRemoteAccess(true, async () => {});
    await vi.waitFor(() => expect(sent()).toEqual([withdrawn, named]));
    await idle();
    await client.setRemoteAccess(true, async () => {});
    await client.setOutsideDashboard(false, async () => {});
    expect(sent()).toEqual([withdrawn, named]);

    // Off for longer than a lease: the ordinary renewal in between still leaves the spare to name.
    await client.setRemoteAccess(false, async () => {});
    await idle();
    const off = await saved();
    delete off.lifecycle.lease;
    await writeFile(path, JSON.stringify(off));
    await client.refresh();
    f.requests.length = 0;
    const brokenTunnel = createCloudConnection({
      ...f.options,
      tunnelDir: path,
      validateEmergencySpare: async () => true,
    });
    await expect(brokenTunnel.setRemoteAccess(true, async () => {})).rejects.toThrow();
    await idle();
    expect(sent()).toEqual([withdrawn]);
    f.requests.length = 0;
    await client.setRemoteAccess(true, async () => {});
    await vi.waitFor(() => expect(sent()).toEqual([named]));
    await idle();
    f.requests.length = 0;

    f.offline();
    await client.setRemoteAccess(false, async () => {});
    await vi.waitFor(async () => expect((await saved()).lifecycle.unavailable).toBe(true));
    expect(sent()).toEqual([withdrawn]);
    f.online();
    await client.refresh(new AbortController().signal);
    expect(sent().slice(0, 2)).toEqual([withdrawn, withdrawn]);
    await idle();
  } finally {
    await f.close();
  }
});

it("aborts an in-flight exchange while keeping its durable intent for retry", async () => {
  const f = await installationFixture();
  let release = () => {};
  try {
    let reached = () => {};
    const started = new Promise<void>((r) => {
      reached = r;
    });
    f.delay(async () => {
      reached();
      await new Promise<void>((r) => {
        release = r;
      });
    });
    const controller = new AbortController();
    const pending = expect(f.client.refresh(controller.signal)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    await started;
    const client = createCloudConnection({
      ...f.options,
      validateEmergencySpare: async () => true,
    });
    const binding = {
      origin: f.options.origin,
      venueId: randomUUID(),
      sourceInstallationId: randomUUID(),
      sourceNodeId: randomUUID(),
      nodeId: randomUUID(),
    };
    let remembered = false;
    void client.rememberEmergencySpare(binding, undefined).then(() => {
      remembered = true;
    });
    await vi.waitFor(() => expect(remembered).toBe(true), { timeout: 500 });
    controller.abort();
    await pending;
    release();
    expect(
      JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")).lifecycle
        .pending,
    ).toBeTruthy();
  } finally {
    release();
    await f.close();
  }
});

it("matches the literal Cloud machine vector", async () => {
  const { machinePayload } = await import("./cloud-installation.js");
  const v = JSON.parse(
    await readFile(new URL("../test/cloud-installation-vector.json", import.meta.url), "utf8"),
  );
  const c = v.claims;
  expect(
    machinePayload(
      {
        origin: c.origin,
        view: { registration: { installationId: c.installationId } },
      } as Parameters<typeof machinePayload>[0],
      { action: c.action, operationId: c.operationId, lease: c.lease, body: c.body },
      c.issuedAt,
    ).toString("base64url"),
  ).toBe(v.proof.payload);
});

it("reports use the applied revision, recover expired authority and stop after a revoked renewal", async () => {
  const f = await installationFixture();
  try {
    const observation = {
      service: "remote_access" as const,
      health: "failed" as const,
      failure: "unavailable" as const,
    };
    await f.client.report([observation]);
    expect(f.requests.map((v) => v[2])).toEqual(["renew", "report"]);
    expect(JSON.parse(String(f.requests.at(-1)![7]))).toMatchObject({
      revision: 0,
      services: [observation],
    });
    f.fail("invalid_proof");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    f.fail("");
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.lifecycle.lease).toBeUndefined();
    expect(saved.lifecycle.pending).toBeUndefined();
    f.revoke();
    expect((await f.client.report([observation])).installation?.state).toBe("revoked");
    expect(f.requests.at(-1)![2]).toBe("renew");
  } finally {
    await f.close();
  }
});

it("queues stop access behind the worker and persists it ahead of an unavailable configuration", async () => {
  const f = await installationFixture();
  let release = () => {};
  try {
    let reached = () => {};
    const entered = new Promise<void>((r) => {
      reached = r;
    });
    f.delay(async () => {
      reached();
      await new Promise<void>((r) => {
        release = r;
      });
    });
    const refresh = f.client.refresh();
    await entered;
    let authorized = false;
    const stop = f.client.revoke(async () => {
      authorized = true;
    });
    const outcome = stop.then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    expect(authorized).toBe(false);
    f.delay(async () => {});
    release();
    await refresh;
    const stopped = await outcome;
    expect(stopped).toHaveProperty("value.installation.state", "revoked");
    expect(authorized).toBe(true);
  } finally {
    release();
    await f.close();
  }
  const second = await installationFixture();
  try {
    await second.client.refresh();
    second.offline();
    await expect(second.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(second.client.revoke(async () => {})).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    const pending = JSON.parse(
      await readFile(join(second.stateDir, "cloud/connection.json"), "utf8"),
    ).lifecycle.pending;
    expect(pending.action).toBe("revoke");
    second.online();
    expect((await createCloudConnection(second.options).refresh()).installation?.state).toBe(
      "revoked",
    );
  } finally {
    await second.close();
  }
});
it("cached observations distinguish fresh healthy from stale health and clear stale failure details", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    const path = join(f.stateDir, "cloud/connection.json"),
      saved = JSON.parse(await readFile(path, "utf8"));
    saved.lifecycle.view.services[0].health = "healthy";
    saved.lifecycle.view.services[0].observedAt = new Date(Date.now() - 10000).toISOString();
    saved.lifecycle.view.services[1].health = "failed";
    saved.lifecycle.view.services[1].failure = "storage";
    saved.lifecycle.view.services[1].observedAt = new Date(Date.now() - 300001).toISOString();
    await writeFile(path, JSON.stringify(saved));
    const view = (await f.client.status()).installation!;
    expect(view.services[0]!.health).toBe("healthy");
    expect(view.services[1]!.health).toBe("unknown");
    expect(view.services[1]!.failure).toBeNull();
  } finally {
    await f.close();
  }
});
it("asks for the fourth service and keeps it when a renewal or report answers three", async () => {
  const f = await installationFixture();
  try {
    const first = await f.client.refresh();
    expect(first.installation!.services.map((s) => s.service)).toContain("content_translation");
    expect(f.requests.at(-1)![2]).toBe("configuration");
    expect(f.requests.at(-1)![7]).toBe('{"servicesVersion":2}');
    const services = (await f.client.status()).installation!.services.map((s) => s.service);
    expect(services).toContain("content_translation");
    await f.client.report([{ service: "remote_access", health: "healthy", failure: null }]);
    expect(f.requests.at(-1)![2]).toBe("report");
    expect((await f.client.status()).installation!.services.map((s) => s.service)).toContain(
      "content_translation",
    );
    f.fail("invalid_proof"); // drops the lease, so the next refresh renews
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    f.fail("");
    await f.client.refresh();
    expect(f.requests.at(-1)![2]).toBe("renew");
    expect((await f.client.status()).installation!.services.map((s) => s.service)).toContain(
      "content_translation",
    );
    const restarted = createCloudConnection(f.options);
    expect((await restarted.status()).installation!.services).toHaveLength(4);
  } finally {
    await f.close();
  }
});

it("accepts the four services in any order", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    const four = (f.replies.get(String(f.requests.at(-1)![4])) as { services: unknown[] }).services;
    f.patch({ services: [four[3], four[2], four[0], four[1]] });
    const status = await f.client.refresh();
    expect(status.installation!.services.map((s) => s.service).sort()).toEqual([
      "content_translation",
      "continuous_backup",
      "remote_access",
      "retained_snapshots",
    ]);
  } finally {
    await f.close();
  }
});

it.each<[string, (s: unknown[]) => unknown[]]>([
  [
    "an unknown fourth service",
    (s: unknown[]) => [s[0], s[1], s[2], { ...(s[3] as object), service: "telepathy" }],
  ],
  ["a service listed twice", (s: unknown[]) => [s[0], s[1], s[2], s[0]]],
  ["an original service missing", (s: unknown[]) => [s[3], s[1], s[2]]],
  ...[0, 1, 2].map((i): [string, (s: unknown[]) => unknown[]] => [
    `a list repeating entry ${i}'s service`,
    (s) => {
      const e = s[i] as Record<string, unknown>;
      return [s[0], s[1], s[2], { ...e, service: [e.service] }];
    },
  ]),
  ...[0, 1, 2, 3].flatMap((i) =>
    (
      [
        ["service", (entry: Record<string, unknown>) => [entry.service]],
        ["state", () => ["ready"]],
        ["health", () => ["healthy"]],
        ["failure", () => ["unavailable"]],
      ] as const
    ).map(([field, value]): [string, (s: unknown[]) => unknown[]] => [
      `a list as entry ${i}'s ${field}`,
      (s) =>
        s.map((entry, j) => {
          const e = entry as Record<string, unknown>;
          return j === i ? { ...e, [field]: value(e) } : e;
        }),
    ]),
  ),
])("refuses a reply with %s", async (_name, change) => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    const four = (f.replies.get(String(f.requests.at(-1)![4])) as { services: unknown[] }).services;
    expect(four).toHaveLength(4);
    f.patch({ services: change(four) });
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
  } finally {
    await f.close();
  }
});

it("drops the fourth service when a configuration reply answers three", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    const four = (f.replies.get(String(f.requests.at(-1)![4])) as { services: unknown[] }).services;
    f.patch({ services: four.slice(0, 3) });
    const status = await f.client.refresh();
    expect(f.requests.at(-1)![2]).toBe("configuration");
    expect(status.installation!.services.map((s) => s.service)).not.toContain(
      "content_translation",
    );
  } finally {
    await f.close();
  }
});

it("does not repeat the fourth service when a report reply carries it", async () => {
  const f = await installationFixture();
  try {
    await f.client.refresh();
    const four = (f.replies.get(String(f.requests.at(-1)![4])) as { services: unknown[] }).services;
    f.patch({ services: four });
    await f.client.report([{ service: "remote_access", health: "healthy", failure: null }]);
    expect(f.requests.at(-1)![2]).toBe("report");
    expect((await f.client.status()).installation!.services).toHaveLength(4);
  } finally {
    await f.close();
  }
});

it.each([
  { bytes: 65536, accepted: true },
  { bytes: 65537, accepted: false },
])("bounds valid installation JSON at $bytes bytes", async ({ bytes, accepted }) => {
  const f = await installationFixture();
  const original = globalThis.fetch;
  const fetching = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const response = await original(url, init);
    const text = await response.text();
    return new Response(text + " ".repeat(bytes - Buffer.byteLength(text)));
  });
  try {
    const result = f.client.refresh();
    if (accepted) expect((await result).installation?.state).toBe("active");
    else await expect(result).rejects.toMatchObject({ code: "cloud.unavailable" });
  } finally {
    fetching.mockRestore();
    await f.close();
  }
});

it("replays configuration after first-refresh renewal succeeds but configuration is unavailable", async () => {
  const f = await installationFixture();
  try {
    f.delay(async () => {
      if (f.requests.at(-1)![2] === "configuration") f.offline();
    });
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    const saved = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.lifecycle.lease).toBeTruthy();
    expect(saved.lifecycle.pending.action).toBe("configuration");
    f.delay(async () => {});
    f.online();
    const status = await createCloudConnection(f.options).refresh();
    expect(status.installation!.services.map((s) => s.service)).toContain("content_translation");
    expect(f.requests[1]![4]).toBe(f.requests[2]![4]);
  } finally {
    await f.close();
  }
});

it("keeps the existing local connection when successor renewal refuses or returns a different binding", async () => {
  const f = await installationFixture();
  const file = join(f.stateDir, "cloud/connection.json");
  try {
    await f.client.refresh();
    const existing = await readFile(file, "utf8");
    const keys = JSON.parse(existing);
    const { registration } = keys.view;
    const renewed = f.replies.get(
      String(f.requests.find((claim) => claim[2] === "renew")?.[4]),
    ) as Record<string, unknown> & { leaseExpiresAt: string };
    const credentials = {
      origin: f.options.origin,
      environment: f.options.environment,
      privateKey: keys.privateKey,
      publicKey: keys.publicKey,
    };
    const { renewCloudHandover } = await import("./cloud-installation.js");
    const request = vi.spyOn(globalThis, "fetch");
    const renew = () => renewCloudHandover(credentials, registration, new AbortController().signal);
    request.mockResolvedValueOnce(Response.json(renewed));
    await expect(renew()).resolves.toMatchObject({ registration });
    for (const reply of [
      new Response("{}", { status: 503 }),
      Response.json({ ...renewed, installationId: randomUUID() }),
      Response.json({ ...renewed, venueId: randomUUID() }),
      Response.json({ ...renewed, organisationId: "invalid" }),
      Response.json({ ...renewed, revokedAt: new Date().toISOString() }),
    ]) {
      request.mockResolvedValueOnce(reply);
      await expect(renew()).rejects.toMatchObject({ code: "cloud.unavailable" });
      expect(await readFile(file, "utf8")).toBe(existing);
    }
    vi.setSystemTime(new Date(renewed.leaseExpiresAt));
    request.mockResolvedValueOnce(Response.json(renewed));
    await expect(renew()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(await readFile(file, "utf8")).toBe(existing);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await f.close();
  }
});

it("exposes only the configured weekly snapshot flag", async () => {
  const f = await installationFixture(undefined, { snapshots: () => "ready" });
  try {
    expect((await f.client.refresh()).installation?.weekly).toBeUndefined();
    const { services } = f.replies.get(String(f.requests.at(-1)![4])) as {
      services: { service: string; state: string; configuration: object }[];
    };
    const snapshots = services.find((s) => s.service === "retained_snapshots")!;
    snapshots.configuration = { schedule: "weekly", secret: "adapter-only" };
    f.patch({ services });
    const result = await f.client.refresh();
    expect(result.installation?.weekly).toBe(true);
    expect(JSON.stringify(result)).not.toContain("adapter-only");
    snapshots.state = "unconfigured";
    f.patch({ services });
    expect((await f.client.refresh()).installation?.weekly).toBeUndefined();
  } finally {
    await f.close();
  }
});
