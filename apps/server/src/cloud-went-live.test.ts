import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { MachineHandler } from "../test/cloud-fixture.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";

async function fixture(options: Parameters<typeof installationFixture>[1] = {}) {
  const f = await installationFixture(undefined, options);
  const path = join(f.stateDir, "cloud/connection.json");
  return {
    ...f,
    path,
    saved: async () => JSON.parse(await readFile(path, "utf8")),
    since: (from: number) => f.requests.slice(from).map((request) => request[2]),
  };
}

it("learns from a refused refresh that the restaurant went live, and still knows after a restart", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    f.replaceByLiveBox();
    const before = f.requests.length;
    const status = await f.client.refresh();
    expect(f.since(before)).toEqual(["configuration"]);
    expect(status.installation).toMatchObject({ state: "revoked", wentLive: true });
    expect((await createCloudConnection(f.options).status()).installation).toMatchObject({
      state: "revoked",
      wentLive: true,
    });
  } finally {
    await f.close();
  }
});

it("says nothing about going live when access was only stopped", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    f.revoke();
    const { installation } = await f.client.refresh();
    expect(installation?.state).toBe("revoked");
    expect(installation).not.toHaveProperty("wentLive");
    expect((await f.saved()).lifecycle).not.toHaveProperty("wentLive");
  } finally {
    await f.close();
  }
});

it("a production box neither saves the field nor shows one already in its file", async () => {
  const f = await fixture({ environment: "production" });
  try {
    f.replaceByLiveBox();
    const { installation } = await f.client.refresh();
    expect(installation?.state).toBe("revoked");
    expect(installation).not.toHaveProperty("wentLive");
    const saved = await f.saved();
    expect(saved.lifecycle).not.toHaveProperty("wentLive");
    saved.lifecycle.wentLive = true;
    await writeFile(f.path, JSON.stringify(saved));
    expect((await createCloudConnection(f.options).status()).installation).not.toHaveProperty(
      "wentLive",
    );
  } finally {
    await f.close();
  }
});

it("ignores a saved mark on a box whose access has not ended, and one that is not true", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    const active = await f.saved();
    active.lifecycle.wentLive = true;
    await writeFile(f.path, JSON.stringify(active));
    expect((await createCloudConnection(f.options).status()).installation).not.toHaveProperty(
      "wentLive",
    );
    f.revoke();
    await f.client.refresh();
    const ended = await f.saved();
    ended.lifecycle.wentLive = "yes";
    await writeFile(f.path, JSON.stringify(ended));
    expect((await createCloudConnection(f.options).status()).installation).not.toHaveProperty(
      "wentLive",
    );
  } finally {
    await f.close();
  }
});

/** A call outside the four lifecycle ones, which Cloud answers with a plain `revoked`: remote
 * access is set up inside the connection's shared turn, an address search outside it. */
async function refused(call: "remote access" | "address") {
  let onRefused: () => void | Promise<void> = () => {};
  const plainRevoked: MachineHandler = async (_values, _saved, _req, res) => {
    await onRefused();
    res.writeHead(403);
    res.end(JSON.stringify({ error: "revoked" }));
  };
  const f = await fixture({
    tunnel: plainRevoked,
    addressLookup: plainRevoked,
  });
  await f.client.refresh();
  await writeFile(f.path, JSON.stringify({ ...(await f.saved()), remoteAccessEnabled: true }));
  const tunnelDir = join(f.stateDir, "tunnel");
  await mkdir(tunnelDir);
  await writeFile(join(tunnelDir, "public-key"), `${randomBytes(32).toString("base64")}\n`);
  const client = createCloudConnection({
    ...f.options,
    ...(call === "remote access" ? { tunnelDir } : {}),
  });
  const before = f.requests.length;
  return {
    ...f,
    client,
    onRefused: (work: typeof onRefused) => {
      onRefused = work;
    },
    sent: () => f.since(before),
    send: () =>
      call === "remote access"
        ? client.refresh()
        : client.addressLookup({ kind: "available" }, async () => {}, new AbortController().signal),
    asked: call === "remote access" ? ["configuration", "tunnel-provision"] : ["address-lookup"],
  };
}
const calls = ["remote access", "address"] as const;

it.each(calls)(
  "renews once after a plain refusal of %s, and learns of going live",
  async (call) => {
    const f = await refused(call);
    try {
      // Going live overlaps the refused call: what the box sent before it was still answered.
      f.onRefused(() => f.replaceByLiveBox());
      await f.send();
      expect(f.sent()).toEqual([...f.asked, "renew"]);
      expect((await createCloudConnection(f.options).status()).installation).toMatchObject({
        state: "revoked",
        wentLive: true,
      });
    } finally {
      await f.close();
    }
  },
);

it.each(calls)(
  "stays connected when the renewal after a refusal of %s succeeds, also after a restart",
  async (call) => {
    const f = await refused(call);
    try {
      const before = (await f.saved()).lifecycle.lease;
      if (call === "remote access")
        await expect(f.send()).rejects.toMatchObject({ code: "cloud.unavailable" });
      else expect(await f.send()).toEqual({ available: false });
      expect(f.sent()).toEqual([...f.asked, "renew"]);
      const { lifecycle } = await f.saved();
      expect(lifecycle.revoked).toBe(false);
      expect(lifecycle.lease).toEqual(
        (f.replies.get(String(f.requests.at(-1)![4])) as { lease: unknown }).lease,
      );
      expect(lifecycle.lease).not.toEqual(before);
      expect((await createCloudConnection(f.options).status()).installation?.state).toBe("active");
    } finally {
      await f.close();
    }
  },
);

it.each(
  (["configuration", "report"] as const).flatMap((action) =>
    (["went live", "accepted", "failed"] as const).map((answer) => [action, answer] as const),
  ),
)("a refusal sends the waiting %s instead of a renewal (%s)", async (action, answer) => {
  const f = await refused("address");
  try {
    let waiting: { operationId: string; body: string } | undefined;
    f.onRefused(async () => {
      f.fail("temporarily_unavailable", 500);
      await expect(
        action === "report"
          ? f.client.report([{ service: "remote_access", health: "healthy", failure: null }])
          : f.client.refresh(),
      ).rejects.toMatchObject({ code: "cloud.unavailable" });
      waiting = (await f.saved()).lifecycle.pending;
      if (answer === "went live") f.replaceByLiveBox();
      if (answer !== "failed") f.fail("");
    });
    await f.send();
    expect(waiting).toMatchObject({ action });
    expect(f.sent()).toEqual(["address-lookup", action, action]);
    expect([f.requests.at(-1)![4], f.requests.at(-1)![7]]).toEqual([
      waiting!.operationId,
      waiting!.body,
    ]);
    const { lifecycle } = await f.saved();
    if (answer === "went live") expect(lifecycle).toMatchObject({ revoked: true, wentLive: true });
    else if (answer === "failed")
      expect(lifecycle).toMatchObject({ revoked: false, pending: waiting });
    else expect((await f.client.status()).installation?.state).toBe("active");
  } finally {
    await f.close();
  }
});

it.each(
  calls.flatMap((call) => (["no answer", 500] as const).map((failure) => [call, failure] as const)),
)(
  "after a refusal of %s, a renewal that fails with %s ends nothing and is sent once; the next contact learns it",
  async (call, failure) => {
    const f = await refused(call);
    try {
      f.onRefused(() => {
        f.replaceByLiveBox();
        if (failure === "no answer") f.lose();
        else f.fail("temporarily_unavailable", failure);
      });
      if (call === "remote access")
        await expect(f.send()).rejects.toMatchObject({ code: "cloud.unavailable" });
      else expect(await f.send()).toEqual({ available: false });
      expect(f.sent()).toEqual([...f.asked, "renew"]);
      const { lifecycle } = await f.saved();
      expect(lifecycle.revoked).toBe(false);
      expect(lifecycle).not.toHaveProperty("wentLive");
      expect(lifecycle).not.toHaveProperty("lease");
      f.fail("");
      expect((await f.client.refresh()).installation).toMatchObject({
        state: "revoked",
        wentLive: true,
      });
      expect(f.sent()).toEqual([...f.asked, "renew", "renew"]);
    } finally {
      await f.close();
    }
  },
);

it("two calls refused at once lead to one renewal, even when it fails", async () => {
  const f = await refused("address");
  try {
    let refusals = 0;
    let both = () => {};
    const arrived = new Promise<void>((resolve) => {
      both = resolve;
    });
    f.onRefused(async () => {
      f.replaceByLiveBox();
      f.fail("temporarily_unavailable", 500);
      if (++refusals === 2) both();
      await arrived;
    });
    await Promise.all([f.send(), f.send()]);
    expect(f.sent()).toEqual([...f.asked, ...f.asked, "renew"]);
    expect((await f.saved()).lifecycle.revoked).toBe(false);
  } finally {
    await f.close();
  }
});

it.each([
  { name: "keeps the spare the box named when access goes on", replaced: false },
  { name: "learns of going live when Cloud no longer takes a spare", replaced: true },
])("the renewal after a refusal $name", async ({ replaced }) => {
  const f = await fixture({
    declineEmergencySpare: replaced,
    remoteAccess: () => ({ state: "ready", configuration: {} }),
    addressLookup: async (_values, _saved, _req, res) => {
      if (replaced) f.replaceByLiveBox();
      res.writeHead(403);
      res.end(JSON.stringify({ error: "revoked" }));
    },
  });
  const key = () =>
    generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" });
  const emergencySpare = {
    sourceNodeId: randomUUID(),
    nodeId: randomUUID(),
    localPublicKey: key().toString("base64"),
    cloudPublicKey: key().toString("base64url"),
    tunnelPublicKey: randomBytes(32).toString("base64"),
  };
  try {
    await f.client.refresh();
    const saved = { ...(await f.saved()), remoteAccessEnabled: true, emergencySpare };
    await writeFile(f.path, JSON.stringify(saved));
    const client = createCloudConnection({
      ...f.options,
      validateEmergencySpare: async () => true,
    });
    const before = f.requests.length;
    await client.addressLookup({ kind: "available" }, async () => {}, new AbortController().signal);
    expect(f.requests.slice(before).map((request) => [request[2], request[7]])).toEqual([
      ["address-lookup", '{"version":1,"kind":"available"}'],
      ["renew", JSON.stringify({ emergencySpare })],
      ...(replaced ? [["renew", "{}"]] : []),
    ]);
    const { lifecycle } = await f.saved();
    expect(lifecycle.revoked).toBe(replaced);
    expect(lifecycle.wentLive).toBe(replaced ? true : undefined);
  } finally {
    await f.close();
  }
});

it("a refusal keeps a stop somebody asked for meanwhile, which then learns of going live", async () => {
  const f = await refused("address");
  try {
    f.onRefused(async () => {
      f.replaceByLiveBox();
      f.fail("temporarily_unavailable", 500);
      await f.client.revoke(async () => {}).catch(() => {});
      f.fail("");
    });
    await f.send();
    expect((await f.saved()).lifecycle.pending.action).toBe("revoke");
    expect((await f.client.refresh()).installation).toMatchObject({
      state: "revoked",
      wentLive: true,
    });
    expect(f.sent()).toEqual(["address-lookup", "revoke", "revoke"]);
  } finally {
    await f.close();
  }
});

it("a refusal of the old connection leaves a renewed lease alone", async () => {
  const f = await refused("address");
  try {
    const renewed = { value: undefined as unknown };
    f.onRefused(async () => {
      const saved = await f.saved();
      delete saved.lifecycle.lease;
      await writeFile(f.path, JSON.stringify(saved));
      await f.client.refresh();
      renewed.value = (await f.saved()).lifecycle.lease;
    });
    await f.send();
    expect(renewed.value).toBeTruthy();
    expect((await f.saved()).lifecycle.lease).toEqual(renewed.value);
    expect(f.sent()).toEqual(["address-lookup", "renew"]);
  } finally {
    await f.close();
  }
});
