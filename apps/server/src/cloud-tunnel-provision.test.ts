import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { AppError } from "@waitron/shared";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { settleOrRelease } from "../test/settle-or-release.js";
import { createCloudConnection } from "./cloud-client.js";
import { readTunnelPublicKey } from "./cloud-tunnel.js";
import { cloudConnectionJob } from "./cloud-worker.js";

async function fixture(environment: "test" | "production" = "test") {
  let mode = "ok";
  const urls: string[] = [],
    envelopeFields: string[][] = [];
  const f = await installationFixture(undefined, {
    environment,
    tunnel: async (_values, saved, req, res, sent) => {
      urls.push(req.url ?? "");
      envelopeFields.push(Object.keys(sent).sort());
      const refusals: Record<string, number> = {
        temporarily_unavailable: 503,
        absent: 404,
        permission_denied: 403,
        remote_plan_required: 403,
        limited: 429,
      };
      if (mode in refusals) {
        res.writeHead(refusals[mode]!);
        res.end(mode === "absent" ? "<h1>Not found</h1>" : JSON.stringify({ error: mode }));
        return;
      }
      if (mode === "lost") {
        mode = "ok";
        req.socket.destroy();
        return;
      }
      if (mode === "conflict" || mode === "invalid_proof" || mode === "revoked") {
        res.writeHead(mode === "conflict" ? 409 : mode === "revoked" ? 403 : 401);
        res.end(JSON.stringify({ error: mode === "conflict" ? "placement_conflict" : mode }));
        return;
      }
      const state = saved as unknown as { lifecycle: { view: Record<string, unknown> } };
      const view = state.lifecycle.view;
      const services = (view.services as Record<string, unknown>[])
        .filter((s) => s.service !== "content_translation")
        .map((s) =>
          s.service === "remote_access"
            ? {
                ...s,
                state: mode === "unconfigured" ? "unconfigured" : "provisioning",
                configuration: mode === "unconfigured" ? {} : placement,
              }
            : s,
        );
      if (mode !== "wrong")
        f.patch({
          services: [
            ...services,
            ...(view.services as Record<string, unknown>[]).filter(
              (s) => s.service === "content_translation",
            ),
          ],
        });
      res.end(
        JSON.stringify({
          ...view,
          services,
          ...(mode === "wrong" ? { installationId: randomUUID() } : {}),
        }),
      );
    },
  });
  const directory = join(f.stateDir, "tunnel");
  await mkdir(directory);
  const publicKey = randomBytes(32).toString("base64");
  const registration = JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8"))
    .view.registration;
  const placement = {
    version: 1,
    installationId: registration.installationId,
    venueId: registration.venueId,
    cellId: randomUUID(),
    address: "10.77.17.2",
    port: 443,
    peerPublicKey: publicKey,
    gatewayPublicKey: randomBytes(32).toString("base64"),
    endpoint: "gateway.example.test:51820",
    staffHostname: `staff-v-${registration.venueId}.cell.example.test`,
    publicHostname: `v-${registration.venueId}.cell.example.test`,
  };
  await writeFile(join(directory, "public-key"), publicKey + "\n");
  const options = { ...f.options, tunnelDir: directory };
  return {
    ...f,
    options,
    directory,
    publicKey,
    placement,
    urls,
    envelopeFields,
    client: createCloudConnection(options),
    mode: (value: string) => {
      mode = value;
    },
    submissions: () => f.requests.filter((v) => v[2] === "tunnel-provision"),
    saved: async () =>
      JSON.parse(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")),
  };
}

it("turns remote access off locally while Cloud is offline, remembers it, and reconnects with the same key", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    expect(JSON.parse(await readFile(join(f.directory, "peer.json"), "utf8")).address).toBe(
      "10.77.17.2",
    );
    f.offline();
    expect(await f.client.setRemoteAccess(false, async () => {})).toMatchObject({
      remoteAccessEnabled: false,
    });
    await expect(readFile(join(f.directory, "peer.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    const restarted = createCloudConnection(f.options);
    expect(await restarted.status()).toMatchObject({
      remoteAccessEnabled: false,
      state: "complete",
    });
    await expect(restarted.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    f.online();
    f.patch({
      services: (await f.saved()).lifecycle.view.services.map((s: { service: string }) =>
        s.service === "remote_access" ? { ...s, state: "unconfigured", configuration: {} } : s,
      ),
    });
    await restarted.refresh();
    await restarted.syncTunnel();
    await expect(readFile(join(f.directory, "peer.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(f.submissions()).toHaveLength(1);
    expect(await restarted.setRemoteAccess(true, async () => {})).toMatchObject({
      remoteAccessEnabled: true,
    });
    await restarted.refresh();
    expect(JSON.parse(await readFile(join(f.directory, "peer.json"), "utf8")).address).toBe(
      "10.77.17.2",
    );
    expect(await readFile(join(f.directory, "public-key"), "utf8")).toBe(f.publicKey + "\n");
    expect(f.submissions()).toHaveLength(2);
  } finally {
    await f.close();
  }
});

it("leaves the local choice alone when the manager is no longer authorised", async () => {
  const f = await fixture();
  try {
    await expect(
      f.client.setRemoteAccess(false, async () => {
        throw new Error("signed out");
      }),
    ).rejects.toThrow("signed out");
    expect((await f.client.status()).remoteAccessEnabled).toBe(true);
    expect((await f.saved()).remoteAccessEnabled).toBeUndefined();
  } finally {
    await f.close();
  }
});

it.each([null, "false", 0])("refuses a malformed saved remote access choice %j", async (value) => {
  const f = await fixture();
  try {
    const saved = await f.saved();
    saved.remoteAccessEnabled = value;
    await writeFile(join(f.stateDir, "cloud/connection.json"), JSON.stringify(saved));
    await expect(f.client.status()).rejects.toMatchObject({ code: "cloud.state_invalid" });
    await expect(f.client.syncTunnel()).rejects.toMatchObject({ code: "cloud.state_invalid" });
    await expect(readFile(join(f.directory, "peer.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  } finally {
    await f.close();
  }
});

it("keeps a failed turn-on off and saves off before a failed peer removal", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    await f.client.setRemoteAccess(false, async () => {});
    await writeFile(join(f.directory, "public-key"), "invalid");
    await expect(f.client.setRemoteAccess(true, async () => {})).rejects.toMatchObject({
      code: "cloud.tunnel_unavailable",
    });
    expect((await f.saved()).remoteAccessEnabled).toBe(false);
    await writeFile(join(f.directory, "public-key"), f.publicKey + "\n");
    await f.client.refresh();
    await expect(readFile(join(f.directory, "peer.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    await f.client.setRemoteAccess(true, async () => {});
    await rm(join(f.directory, "peer.json"));
    await mkdir(join(f.directory, "peer.json"));
    await expect(f.client.setRemoteAccess(false, async () => {})).rejects.toMatchObject({
      code: "cloud.tunnel_unavailable",
    });
    expect((await f.saved()).remoteAccessEnabled).toBe(false);
  } finally {
    await f.close();
  }
});
it("refuses turn-on after a Cloud stop is pending or confirmed", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    await f.client.setRemoteAccess(false, async () => {});
    f.offline();
    await expect(f.client.revoke(async () => {})).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    await expect(f.client.setRemoteAccess(true, async () => {})).rejects.toMatchObject({
      code: "cloud.not_configured",
    });
    expect((await f.saved()).remoteAccessEnabled).toBe(false);
    f.online();
    await f.client.revoke(async () => {});
    await expect(f.client.setRemoteAccess(true, async () => {})).rejects.toMatchObject({
      code: "cloud.not_configured",
    });
    expect((await f.saved()).remoteAccessEnabled).toBe(false);
  } finally {
    await f.close();
  }
});

const environments = ["test", "production"] as const;
it.each(environments)("signs the tunnel request in %s", async (environment) => {
  const f = await fixture(environment);
  try {
    if (environment === "production") {
      expect((await f.client.refresh()).remoteAccessEnabled).toBe(false);
      expect(f.submissions()).toHaveLength(0);
      await f.client.setRemoteAccess(true, async () => {});
    }
    const withoutTunnel = createCloudConnection({ ...f.options, tunnelDir: undefined });
    await withoutTunnel.refresh();
    await withoutTunnel.refresh();
    const status = await f.client.refresh();
    expect(f.submissions()).toHaveLength(1);
    expect(f.urls).toEqual(["/api/installations/tunnel-provision"]);
    expect(f.envelopeFields).toEqual([["payload", "signature"]]);
    const request = f.submissions()[0]!;
    expect(request.slice(0, 4)).toEqual([
      "waitron-cloud-machine-v1",
      f.options.origin,
      "tunnel-provision",
      f.installationId,
    ]);
    expect(request[4]).toMatch(/^[0-9a-f-]{36}$/);
    expect(request[6]).toBe(JSON.stringify((await f.saved()).lifecycle.lease));
    expect(request[7]).toBe(JSON.stringify({ peerPublicKey: f.publicKey }));
    expect(status.installation?.services.find((s) => s.service === "remote_access")?.state).toBe(
      "provisioning",
    );
    expect(status.installation?.services.some((s) => s.service === "content_translation")).toBe(
      true,
    );
    await f.client.refresh();
    expect(f.submissions()).toHaveLength(1);
    expect(
      (await f.client.status()).installation?.services.some(
        (s) => s.service === "content_translation",
      ),
    ).toBe(true);
    expect(JSON.stringify(status)).not.toContain(f.publicKey);
  } finally {
    await f.close();
  }
});

it("retries a lost reply after restart with the same key and a fresh operation", async () => {
  const f = await fixture();
  try {
    f.mode("lost");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await createCloudConnection(f.options).refresh();
    const requests = f.submissions();
    expect(requests).toHaveLength(2);
    expect(requests[0]![7]).toBe(requests[1]![7]);
    expect(requests[0]![4]).not.toBe(requests[1]![4]);
    expect(await readFile(join(f.directory, "public-key"), "utf8")).toBe(f.publicKey + "\n");
  } finally {
    await f.close();
  }
});

it("stops retrying a placement conflict across refreshes and restarts", async () => {
  const f = await fixture();
  try {
    f.mode("conflict");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_conflict" });
    await expect(createCloudConnection(f.options).refresh()).rejects.toMatchObject({
      code: "cloud.tunnel_conflict",
    });
    expect(f.submissions()).toHaveLength(1);
    expect((await f.client.status()).installation?.state).toBe("active");
    f.offline();
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await f.client.status()).installation?.state).toBe("unavailable");
    f.online();
    expect((await f.client.revoke(async () => {})).installation?.state).toBe("revoked");
  } finally {
    await f.close();
  }
});

/** Stands in for the tunnel container, which publishes a new key when asked for one. */
async function publishFreshKey(directory: string) {
  const fresh = randomBytes(32).toString("base64");
  await vi.waitFor(() => stat(join(directory, "rotate-key")));
  await writeFile(join(directory, "public-key"), fresh + "\n");
  await rm(join(directory, "rotate-key"));
  return fresh;
}

it("asks Cloud once with a fresh key on each press after a refusal, and never from the minute's job", async () => {
  const f = await fixture();
  const press = () => f.client.refresh(undefined, undefined, async () => {});
  const job = cloudConnectionJob({ connection: f.client, isPrimary: () => true });
  const pass = () => job.pass({ now: new Date(), signal: new AbortController().signal });
  const submitted = () => f.submissions().map((v) => JSON.parse(String(v[7])).peerPublicKey);
  const conflict = { code: "cloud.tunnel_conflict" };
  try {
    f.mode("conflict");
    await expect(press()).rejects.toMatchObject(conflict);
    expect(submitted()).toEqual([f.publicKey]);
    await expect(pass()).rejects.toMatchObject(conflict);
    await expect(pass()).rejects.toMatchObject(conflict);
    expect(submitted()).toEqual([f.publicKey]);
    expect(await readFile(join(f.directory, "public-key"), "utf8")).toBe(f.publicKey + "\n");

    const refused = expect(press()).rejects.toMatchObject(conflict);
    const second = await publishFreshKey(f.directory);
    await refused;
    expect((await f.saved()).lifecycle.tunnelConflict).toBe(true);
    await expect(pass()).rejects.toMatchObject(conflict);
    expect(submitted()).toEqual([f.publicKey, second]);

    f.mode("ok");
    const accepted = press();
    const third = await publishFreshKey(f.directory);
    f.placement.peerPublicKey = third;
    expect((await accepted).installation?.state).toBe("active");
    expect((await f.saved()).lifecycle.tunnelConflict).toBeUndefined();
    await pass();
    expect(submitted()).toEqual([f.publicKey, second, third]);
  } finally {
    await f.close();
  }
});

it("keeps the conflict when the tunnel program does not answer a press, and a later press can clear it", async () => {
  const f = await fixture();
  const conflict = { code: "cloud.tunnel_conflict" };
  try {
    f.mode("conflict");
    await expect(f.client.refresh()).rejects.toMatchObject(conflict);
    const stop = new AbortController();
    const unanswered = expect(
      f.client.refresh(stop.signal, undefined, async () => {}),
    ).rejects.toMatchObject(conflict);
    await vi.waitFor(() => stat(join(f.directory, "rotate-key")));
    stop.abort();
    await unanswered;
    expect((await f.saved()).lifecycle.tunnelConflict).toBe(true);

    f.mode("ok");
    await publishFreshKey(f.directory);
    await expect(f.client.refresh()).rejects.toMatchObject(conflict);
    expect(f.submissions()).toHaveLength(1);

    const accepted = f.client.refresh(undefined, undefined, async () => {});
    f.placement.peerPublicKey = await publishFreshKey(f.directory);
    await accepted;
    expect((await f.saved()).lifecycle.tunnelConflict).toBeUndefined();
    expect(f.submissions()).toHaveLength(2);
  } finally {
    await f.close();
  }
});

it.each([
  ["no placement", false],
  ["an older placement", true],
])(
  "submits nothing when the box stops being primary while the tunnel program makes a key and Cloud lists %s",
  async (_listed, older) => {
    const f = await fixture();
    let primary = true;
    try {
      if (older) await configuredRemote(f, "ready", randomBytes(32).toString("base64"));
      f.mode("conflict");
      await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_conflict" });
      const refused = expect(
        f.client.refresh(undefined, undefined, async () => {
          if (!primary) throw new AppError("cloud.not_primary", {});
        }),
      ).rejects.toMatchObject({ code: "cloud.not_primary" });
      await vi.waitFor(() => stat(join(f.directory, "rotate-key")));
      primary = false;
      await publishFreshKey(f.directory);
      await refused;
      expect(f.submissions()).toHaveLength(1);
      expect((await f.saved()).lifecycle.tunnelConflict).toBe(true);
    } finally {
      await f.close();
    }
  },
);

it("reports a second refusal as a conflict while Cloud still lists an older placement", async () => {
  const f = await fixture();
  const conflict = { code: "cloud.tunnel_conflict" };
  const peer = join(f.directory, "peer.json");
  try {
    await configuredRemote(f, "ready", randomBytes(32).toString("base64"));
    await writeFile(peer, "{}");
    f.mode("conflict");
    await expect(f.client.refresh()).rejects.toMatchObject(conflict);
    await expect(stat(peer)).rejects.toMatchObject({ code: "ENOENT" });

    const refused = expect(
      f.client.refresh(undefined, undefined, async () => {}),
    ).rejects.toMatchObject(conflict);
    const fresh = await publishFreshKey(f.directory);
    await refused;
    expect(f.submissions()).toHaveLength(2);
    expect((await f.saved()).lifecycle.tunnelConflict).toBe(true);
    await expect(stat(peer)).rejects.toMatchObject({ code: "ENOENT" });

    f.placement.port = 1;
    await configuredRemote(f, "ready", fresh);
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_unavailable" });
  } finally {
    await f.close();
  }
});

it("turns remote access back on after a conflict while Cloud lists an older placement, and a press sends a fresh key", async () => {
  const f = await fixture();
  try {
    await configuredRemote(f, "ready", randomBytes(32).toString("base64"));
    f.mode("conflict");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_conflict" });
    await f.client.setRemoteAccess(false, async () => {});
    expect(await f.client.setRemoteAccess(true, async () => {})).toMatchObject({
      remoteAccessEnabled: true,
    });
    expect((await f.saved()).remoteAccessEnabled).toBe(true);

    f.mode("ok");
    const accepted = f.client.refresh(undefined, undefined, async () => {});
    const fresh = await publishFreshKey(f.directory);
    f.placement.peerPublicKey = fresh;
    await accepted;
    expect(f.submissions().map((v) => JSON.parse(String(v[7])).peerPublicKey)).toEqual([
      f.publicKey,
      fresh,
    ]);
    expect(JSON.parse(await readFile(join(f.directory, "peer.json"), "utf8")).address).toBe(
      f.placement.address,
    );
  } finally {
    await f.close();
  }
});

it("reports a failure when Cloud accepts the key but answers with a placement for another", async () => {
  const f = await fixture();
  try {
    f.placement.peerPublicKey = randomBytes(32).toString("base64");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_unavailable" });
    expect(f.submissions()).toHaveLength(1);
    await expect(stat(join(f.directory, "peer.json"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await f.close();
  }
});

it("rejects another installation's reply without replacing the last configuration", async () => {
  const f = await fixture();
  try {
    f.mode("wrong");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await f.saved()).lifecycle.view.installationId).toBe(f.installationId);
    expect(
      (await f.client.status()).installation?.services.find((s) => s.service === "remote_access")
        ?.state,
    ).toBe("unconfigured");
  } finally {
    await f.close();
  }
});

it("renews a refused proof on the next refresh and never retries a revoked installation", async () => {
  const f = await fixture();
  try {
    f.mode("invalid_proof");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await f.saved()).lifecycle.lease).toBeUndefined();
    f.mode("revoked");
    f.delay(async () => {
      if (f.submissions().length === 2) f.revoke();
    });
    const { installation } = await f.client.refresh();
    expect(installation?.state).toBe("revoked");
    expect(installation).not.toHaveProperty("wentLive");
    expect(f.requests.at(-1)?.[2]).toBe("renew");
    const count = f.requests.length;
    await createCloudConnection(f.options).refresh();
    expect(f.requests).toHaveLength(count);
  } finally {
    await f.close();
  }
});

it("keeps an unconfigured 200 reply unconfigured", async () => {
  const f = await fixture();
  try {
    f.mode("unconfigured");
    const status = await f.client.refresh();
    expect(f.submissions()).toHaveLength(1);
    expect(status.installation?.services.find((s) => s.service === "remote_access")?.state).toBe(
      "unconfigured",
    );
    expect(
      (await f.saved()).lifecycle.view.services.find(
        (s: { service: string }) => s.service === "remote_access",
      ).configuration,
    ).toEqual({});
  } finally {
    await f.close();
  }
});

it("does not submit without the optional directory or key, or after revocation", async () => {
  const f = await fixture();
  try {
    await createCloudConnection({ ...f.options, tunnelDir: undefined }).refresh();
    await rm(join(f.directory, "public-key"));
    await f.client.refresh();
    await f.client.revoke(async () => {});
    await writeFile(join(f.directory, "public-key"), f.publicKey);
    await f.client.refresh();
    expect(f.submissions()).toHaveLength(0);
  } finally {
    await f.close();
  }
});

it("does not submit for an unpaired production installation", async () => {
  const f = await fixture("production");
  try {
    expect(
      (
        await createCloudConnection({
          ...f.options,
          stateDir: join(f.stateDir, "unpaired"),
        }).refresh()
      ).state,
    ).toBe("not_connected");
    expect(f.submissions()).toHaveLength(0);
  } finally {
    await f.close();
  }
});

it.each([false, "true", {}])("refuses a malformed terminal-conflict marker %j", async (value) => {
  const f = await fixture();
  try {
    await createCloudConnection({ ...f.options, tunnelDir: undefined }).refresh();
    const state = await f.saved();
    state.lifecycle.tunnelConflict = value;
    await writeFile(join(f.stateDir, "cloud/connection.json"), JSON.stringify(state));
    await expect(f.client.status()).rejects.toMatchObject({ code: "cloud.state_invalid" });
  } finally {
    await f.close();
  }
});

it.each(["bad", "oversized", "link", "noncanonical", "directory"])(
  "refuses a %s public-key file without submitting it",
  async (kind) => {
    const f = await fixture();
    try {
      const path = join(f.directory, "public-key");
      if (kind === "link") {
        await rm(path);
        await writeFile(join(f.directory, "other"), f.publicKey);
        await symlink(join(f.directory, "other"), path);
      } else if (kind === "directory") {
        await rm(path);
        await mkdir(path);
      } else
        await writeFile(
          path,
          kind === "bad"
            ? "invalid"
            : kind === "noncanonical"
              ? "A".repeat(42) + "B="
              : f.publicKey + "\n\n",
        );
      await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_unavailable" });
      expect(f.submissions()).toHaveLength(0);
    } finally {
      await f.close();
    }
  },
);

async function configuredRemote(
  f: Awaited<ReturnType<typeof fixture>>,
  state: string,
  peerPublicKey = f.publicKey,
) {
  await createCloudConnection({ ...f.options, tunnelDir: undefined }).refresh();
  f.patch({
    services: (await f.saved()).lifecycle.view.services.map((s: { service: string }) =>
      s.service === "remote_access"
        ? { ...s, state, configuration: { ...f.placement, peerPublicKey } }
        : s,
    ),
  });
}

it.each([
  ["temporarily_unavailable", "cloud.unavailable"],
  ["absent", "cloud.unavailable"],
  ["permission_denied", "cloud.tunnel_refused"],
  ["limited", "cloud.unavailable"],
] as const)("keeps control active when the tunnel receiver answers %s", async (mode, code) => {
  const f = await fixture();
  try {
    f.mode(mode);
    await expect(f.client.refresh()).rejects.toMatchObject({ code });
    expect((await f.client.status()).installation?.state).toBe("active");
    expect((await f.saved()).lifecycle.tunnelConflict).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("still reads emergency status after a production tunnel failure while Refresh reports it", async () => {
  const f = await fixture("production");
  const errors: unknown[] = [];
  try {
    await f.client.setRemoteAccess(true, async () => {});
    f.mode("temporarily_unavailable");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    const job = cloudConnectionJob({
      connection: f.client,
      isPrimary: () => true,
      managementOrigin: "https://staff.example.test",
      onError: (error) => errors.push(error),
    });
    await job.pass({ now: new Date(), signal: new AbortController().signal });
    expect(f.submissions()).toHaveLength(2);
    expect(f.requests.filter((v) => v[2] === "emergency-hosting-display")).toHaveLength(1);
    expect(errors).toMatchObject([{ code: "cloud.unavailable" }]);
  } finally {
    await f.close();
  }
});

it("reports that the plan excludes remote access and retries after the venue starts its trial", async () => {
  const f = await fixture();
  try {
    f.mode("remote_plan_required");
    const logged: unknown[] = [];
    const certificateChecks: AbortSignal[] = [];
    const signal = new AbortController().signal;
    const job = cloudConnectionJob({
      connection: { ...f.client, staffCertificate: async () => true },
      isPrimary: () => true,
      onError: (error) => logged.push(error),
      onStaffCertificate: (certificateSignal) => certificateChecks.push(certificateSignal),
    });
    await job.pass({ now: new Date(), signal });
    expect(logged).toMatchObject([{ code: "cloud.tunnel_plan_required" }]);
    expect(certificateChecks).toEqual([signal]);
    const restarted = createCloudConnection(f.options);
    expect(await restarted.status()).toMatchObject({
      installation: { state: "active" },
      remoteAccessPlanRequired: true,
    });
    expect(await restarted.customerMenuStatus()).toEqual({ status: "plan_required" });
    expect(await restarted.setRemoteAccess(false, async () => {})).not.toHaveProperty(
      "remoteAccessPlanRequired",
    );
    await restarted.setRemoteAccess(true, async () => {});
    await expect(readFile(join(f.directory, "peer.json"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    f.mode("ok");
    expect(await restarted.refresh()).not.toHaveProperty("remoteAccessPlanRequired");
    expect(await restarted.status()).not.toHaveProperty("remoteAccessPlanRequired");
    expect(f.submissions()).toHaveLength(2);
    expect(JSON.parse(await readFile(join(f.directory, "peer.json"), "utf8")).address).toBe(
      f.placement.address,
    );
  } finally {
    await f.close();
  }
});

it.each(["provisioning", "ready", "failed"])(
  "does not reprovision a %s placement with the saved key",
  async (state) => {
    const f = await fixture();
    try {
      await configuredRemote(f, state);
      await f.client.refresh();
      await f.client.refresh();
      expect(f.submissions()).toHaveLength(0);
      expect(
        (await f.client.status()).installation?.services.find((s) => s.service === "remote_access")
          ?.state,
      ).toBe(state);
    } finally {
      await f.close();
    }
  },
);

it("submits the persisted key when the existing placement holds a different key", async () => {
  const f = await fixture();
  try {
    await configuredRemote(f, "ready", randomBytes(32).toString("base64"));
    await f.client.refresh();
    expect(f.submissions().map((v) => v[7])).toEqual([
      JSON.stringify({ peerPublicKey: f.publicKey }),
    ]);
  } finally {
    await f.close();
  }
});

it("accepts a later matching placement without repeating the refused key submission", async () => {
  const f = await fixture();
  try {
    f.mode("conflict");
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.tunnel_conflict" });
    await configuredRemote(f, "ready");
    await expect(f.client.refresh()).resolves.toMatchObject({ installation: { state: "active" } });
    expect(f.submissions()).toHaveLength(1);
  } finally {
    await f.close();
  }
});

it("does not turn a control request's placement-conflict response into a terminal tunnel refusal", async () => {
  const f = await fixture();
  try {
    f.fail("placement_conflict", 409);
    await expect(f.client.refresh()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect((await f.saved()).lifecycle.tunnelConflict).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("refuses a FIFO public-key file without waiting for a writer", async () => {
  const f = await fixture();
  try {
    const path = join(f.directory, "public-key");
    await rm(path);
    execFileSync("mkfifo", [path]);
    const result = await settleOrRelease(f.client.refresh(), path, 5000);
    expect(
      result.settled,
      "the refresh must settle within 5 s; a key read waiting for a FIFO writer never does",
    ).toBe(true);
    expect(result).toMatchObject({ error: { code: "cloud.tunnel_unavailable" } });
    expect(f.submissions()).toHaveLength(0);
  } finally {
    await f.close();
  }
});

it("saves a renewed planned successor so reload can configure its tunnel, without replacing an independent connection", async () => {
  const f = await fixture();
  onTestFinished(async () => {
    vi.restoreAllMocks();
    await f.close();
  });
  await f.client.refresh();
  const file = join(f.stateDir, "cloud/connection.json");
  const saved = await f.saved();
  const { installationId, venueId } = f.placement;
  const successor = {
    installationId,
    venueId,
    operationId: randomUUID(),
    privateKey: saved.privateKey,
    publicKey: saved.publicKey,
    tunnelPublicKey: f.publicKey,
  };
  const signal = new AbortController().signal;
  const allowed = async () => true;
  const renewed = f.replies.get(String(f.requests.find((claim) => claim[2] === "renew")?.[4])) as {
    services: { service: string }[];
  };
  const renewal = (configuration: object, state = "provisioning") =>
    Response.json({
      ...renewed,
      services: renewed.services
        .filter(({ service }) => service !== "content_translation")
        .map((service) =>
          service.service === "remote_access" ? { ...service, state, configuration } : service,
        ),
    });
  const request = vi.spyOn(globalThis, "fetch");
  expect(await f.client.adoptPlannedHandover(successor, allowed, signal)).toBe(false);
  expect(request).not.toHaveBeenCalled();
  await rm(file);

  request.mockResolvedValueOnce(
    renewal({
      ...f.placement,
      peerPublicKey: randomBytes(32).toString("base64"),
    }),
  );
  expect(await f.client.adoptPlannedHandover(successor, allowed, signal)).toBe(false);
  await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });

  request.mockResolvedValueOnce(renewal(f.placement, "failed"));
  expect(await f.client.adoptPlannedHandover(successor, allowed, signal)).toBe(false);
  await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });

  request.mockResolvedValueOnce(renewal(f.placement));
  expect(await f.client.adoptPlannedHandover(successor, async () => false, signal)).toBe(false);
  await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });

  request.mockImplementationOnce(async () => {
    await writeFile(file, JSON.stringify(saved), { mode: 0o600 });
    return renewal(f.placement);
  });
  expect(await f.client.adoptPlannedHandover(successor, allowed, signal)).toBe(false);
  expect(await f.saved()).toEqual(saved);
  await rm(file);

  request.mockResolvedValueOnce(renewal(f.placement));
  expect(await f.client.adoptPlannedHandover(successor, allowed, signal)).toBe(true);
  expect(request).toHaveBeenCalledTimes(5);
  const restarted = createCloudConnection(f.options);
  expect(await restarted.status()).toMatchObject({
    state: "complete",
    code: "",
    remoteAccessEnabled: true,
    registration: { installationId, venueId },
  });
  await restarted.syncTunnel();
  expect(JSON.parse(await readFile(join(f.directory, "peer.json"), "utf8"))).toEqual({
    address: "10.77.17.2",
    endpoint: "gateway.example.test:51820",
    gatewayPublicKey: f.placement.gatewayPublicKey,
  });
});

it.each(["test", "production"] as const)(
  "offers a fresh tunnel key when a stopped %s box connects again, and a stale press keeps it",
  async (environment) => {
    const f = await fixture(environment);
    try {
      await f.client.setRemoteAccess(true, async () => {});
      await f.client.refresh();
      await f.client.revoke(async () => {});
      f.acceptAgain();
      const press = f.client.start(false, async () => {});
      const fresh = await publishFreshKey(f.directory);
      const begun = await press;
      expect((await f.client.start(false, async () => {})).requestId).toBe(begun.requestId);
      await expect(stat(join(f.directory, "rotate-key"))).rejects.toMatchObject({ code: "ENOENT" });

      f.approve();
      await f.client.check();
      const choice = {
        requestId: begun.requestId!,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
      };
      await f.client.complete(choice, async () => {});
      await f.client.setRemoteAccess(true, async () => {});
      f.patch({});
      f.placement.peerPublicKey = fresh;
      await f.client.refresh();
      expect(f.submissions().map((v) => JSON.parse(String(v[7])).peerPublicKey)).toEqual([
        f.publicKey,
        fresh,
      ]);
    } finally {
      await f.close();
    }
  },
);

it("keeps the venue number when a wrong-business refusal ends during the tunnel key wait, and remote access then uses the new key", async () => {
  const f = await fixture("production");
  try {
    await f.client.revoke(async () => {});
    f.acceptAgain();
    const press = f.client.start(false, async () => {});
    await publishFreshKey(f.directory);
    const requestId = (await press).requestId!;
    f.patchReply({ refusal: "venue_in_other_business" });
    await f.client.check();
    const warnedPress = async (meanwhile: () => void) => {
      const settled = Promise.allSettled([f.client.start(false, async () => {}, requestId)]);
      await vi.waitFor(() => stat(join(f.directory, "rotate-key")));
      meanwhile();
      const fresh = await publishFreshKey(f.directory);
      const [result] = await settled;
      expect(await f.options.readVenueId()).toBe(f.venueId);
      return { fresh, result };
    };
    for (const [fail, recover, code] of [
      [f.reject, f.accept, "cloud.unavailable"],
      [f.unavailable, f.available, "cloud.request_unavailable"],
    ] as const) {
      expect((await warnedPress(fail)).result).toMatchObject({ reason: { code } });
      recover();
    }
    const { fresh, result } = await warnedPress(() => {
      f.patchReply({});
      f.approve();
    });
    expect(result).toMatchObject({ value: { state: "awaiting_local", requestId } });
    const { organisationId, legalBusinessId } = f;
    await f.client.complete({ requestId, organisationId, legalBusinessId }, async () => {});
    await f.client.setRemoteAccess(true, async () => {});
    f.placement.peerPublicKey = fresh;
    await f.client.refresh();
    expect(f.submissions().map((v) => JSON.parse(String(v[7])).peerPublicKey)).toEqual([fresh]);
    await stat(join(f.directory, "peer.json"));
  } finally {
    await f.close();
  }
});

it("changes nothing saved when rights end while Connect again waits for the tunnel key, and a later press works", async () => {
  const f = await fixture();
  try {
    await f.client.revoke(async () => {});
    f.acceptAgain();
    const saved = await f.saved();
    let primary = true;
    const refused = expect(
      f.client.start(false, async () => {
        if (!primary) throw new AppError("cloud.not_primary", {});
      }),
    ).rejects.toMatchObject({ code: "cloud.not_primary" });
    await vi.waitFor(() => stat(join(f.directory, "rotate-key")));
    primary = false;
    await publishFreshKey(f.directory);
    await refused;
    expect(await f.saved()).toEqual(saved);
    expect(await f.options.readVenueId()).toBe(f.venueId);

    const press = f.client.start(false, async () => {});
    await publishFreshKey(f.directory);
    expect((await press).state).toBe("awaiting_cloud");
  } finally {
    await f.close();
  }
});

it.each([
  ["empty", ""],
  ["garbage", "not a key\n"],
])("still gets a fresh tunnel key on Connect again when the old key file is %s", async (_, old) => {
  const f = await fixture("production");
  try {
    await f.client.revoke(async () => {});
    f.acceptAgain();
    await writeFile(join(f.directory, "public-key"), old);
    const press = f.client.start(false, async () => {});
    const fresh = await publishFreshKey(f.directory);
    expect((await press).state).toBe("awaiting_cloud");
    expect(await readTunnelPublicKey(f.directory)).toBe(fresh);
  } finally {
    await f.close();
  }
});

it("connects again when the tunnel program does not answer, and never offers the old key", async () => {
  const f = await fixture("production");
  try {
    await f.client.revoke(async () => {});
    f.acceptAgain();
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(limit.signal);
    onTestFinished(() => timeout.mockRestore());
    const press = f.client.start(false, async () => {});
    await vi.waitFor(() => stat(join(f.directory, "rotate-key")));
    limit.abort();
    expect((await press).state).toBe("awaiting_cloud");
    expect(await readTunnelPublicKey(f.directory)).toBeUndefined();
    await stat(join(f.directory, "rotate-key"));
  } finally {
    await f.close();
  }
});
