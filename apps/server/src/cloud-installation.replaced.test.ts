import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import type { MachineHandler } from "../test/cloud-fixture.js";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import { createCloudConnection } from "./cloud-client.js";

async function fixture(options: Parameters<typeof installationFixture>[1] = {}) {
  const f = await installationFixture(undefined, { environment: "production", ...options });
  const path = join(f.stateDir, "cloud/connection.json");
  const saved = async () => JSON.parse(await readFile(path, "utf8"));
  return {
    ...f,
    saved,
    patchLifecycle: async (patch: object) => {
      const state = await saved();
      await writeFile(
        path,
        JSON.stringify({ ...state, lifecycle: { ...state.lifecycle, ...patch } }),
      );
    },
    afterRestart: async () => (await createCloudConnection(f.options).status()).installation,
  };
}

it.each(["refresh", "revoke"] as const)(
  "keeps Cloud's answer to %s that another box took this one's place, also after a restart",
  async (action) => {
    const f = await fixture();
    try {
      await f.client.refresh();
      f.replaceByLiveBox();
      const { installation } =
        action === "refresh" ? await f.client.refresh() : await f.client.revoke(async () => {});
      expect(installation).toMatchObject({ state: "revoked", replaced: true });
      expect(await f.afterRestart()).toMatchObject({ state: "revoked", replaced: true });
    } finally {
      await f.close();
    }
  },
);

it("says nothing of another box when access was only stopped, or on a mark that does not hold", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    await f.patchLifecycle({ replaced: true });
    expect(await f.afterRestart()).not.toHaveProperty("replaced");
    f.revoke();
    const { installation } = await f.client.refresh();
    expect(installation?.state).toBe("revoked");
    expect(installation).not.toHaveProperty("replaced");
    await f.patchLifecycle({ replaced: "yes" });
    expect(await f.afterRestart()).not.toHaveProperty("replaced");
  } finally {
    await f.close();
  }
});

it("a practice box neither saves the mark nor shows one already in its file", async () => {
  const f = await fixture({ environment: "test" });
  try {
    await f.client.refresh();
    f.replaceByLiveBox();
    const { installation } = await f.client.refresh();
    expect(installation?.state).toBe("revoked");
    expect(installation).not.toHaveProperty("replaced");
    expect((await f.saved()).lifecycle).not.toHaveProperty("replaced");
    await f.patchLifecycle({ replaced: true });
    expect(await f.afterRestart()).not.toHaveProperty("replaced");
  } finally {
    await f.close();
  }
});

/** The call gets one plain `revoked`, as Cloud answers every call but the box's own look. */
async function refusedOnce(call: "prices" | "tunnel", replacedMeanwhile: boolean) {
  let refusals = 0;
  const answer: MachineHandler = async (_values, _saved, _req, res) => {
    const refuse = refusals++ === 0;
    if (refuse && replacedMeanwhile) f.replaceByLiveBox();
    res.writeHead(refuse ? 403 : 503);
    res.end(JSON.stringify({ error: refuse ? "revoked" : "unavailable" }));
  };
  const f = await fixture({ billing: answer, tunnel: answer });
  await f.client.refresh();
  const tunnelDir = join(f.stateDir, "tunnel");
  await mkdir(tunnelDir);
  await writeFile(join(tunnelDir, "public-key"), `${randomBytes(32).toString("base64")}\n`);
  const client = createCloudConnection({ ...f.options, tunnelDir });
  const look = async () => (await client.refresh(undefined, () => {})).installation;
  if (call === "prices") await client.billing().catch(() => {});
  else {
    await client.setRemoteAccess(true, async () => {});
    await look();
  }
  expect(refusals).toBe(1);
  return { ...f, client, look };
}

it.each(["prices", "tunnel"] as const)(
  "after a plain refusal of the %s call, the next look learns that another box took its place",
  async (call) => {
    const f = await refusedOnce(call, true);
    try {
      expect((await f.client.status()).installation?.state).toBe("unavailable");
      expect(await f.look()).toMatchObject({ state: "revoked", replaced: true });
    } finally {
      await f.close();
    }
  },
);

it.each(["prices", "tunnel"] as const)(
  "a current box refused once by the %s call is active again at the next look",
  async (call) => {
    const f = await refusedOnce(call, false);
    try {
      expect((await f.client.status()).installation?.state).toBe("unavailable");
      expect((await f.look())?.state).toBe("active");
    } finally {
      await f.close();
    }
  },
);

it("drops the mark and keeps the venue number once the box takes its place back", async () => {
  const f = await fixture();
  try {
    await f.client.refresh();
    f.replaceByLiveBox();
    const { venueId } = await f.client.refresh();
    f.acceptAgain();
    const request = await f.client.start(false, async () => {});
    expect([request.state, request.venueId]).toEqual(["awaiting_cloud", venueId]);
    f.approve();
    await f.client.check();
    await f.client.complete(
      {
        requestId: request.requestId!,
        organisationId: f.organisationId,
        legalBusinessId: f.legalBusinessId,
      },
      async () => {},
    );
    const back = await f.client.refresh();
    expect([back.venueId, back.installation?.state]).toEqual([venueId, "active"]);
    expect(back.installation).not.toHaveProperty("replaced");
    expect((await f.saved()).lifecycle).not.toHaveProperty("replaced");
  } finally {
    await f.close();
  }
});

async function live() {
  const f = await fixture({ startupRenewal: true });
  onTestFinished(() => f.close());
  const file = join(f.stateDir, "cloud/connection.json");
  const { saved } = f;
  const seen: unknown[] = [];
  const client = createCloudConnection({
    ...f.options,
    onReplacementChart: async (chart) => {
      seen.push([chart, (await saved()).lifecycle?.revoked === true]);
    },
  });
  return { ...f, client, seen, saved, file };
}

it.each(["renew", "configuration", "report", "revoke"])(
  "checks a Live %s proof before saving lost access",
  async (action) => {
    const f = await live();
    if (action !== "renew") await f.client.refresh();
    f.replaceByLiveBox("proof");
    if (action === "report")
      await f.client.report([{ service: "remote_access", health: "healthy", failure: null }]);
    else if (action === "revoke") await f.client.revoke(async () => {});
    else await f.client.refresh();
    expect(f.requests.at(-1)?.[2]).toBe(action);
    expect(f.seen).toEqual([["proof", false]]);
    expect((await f.saved()).lifecycle.revoked).toBe(true);
  },
);

it.each(["startup", "running"])(
  "discards a late replacement reply after a fresh registration (%s)",
  async (mode) => {
    const f = await live();
    const id = randomUUID();
    f.delay(async () => {
      const next = await f.saved();
      next.view.registration.installationId = id;
      delete next.lifecycle;
      await writeFile(f.file, JSON.stringify(next));
    });
    f.replaceByLiveBox("old");
    await expect(
      mode === "startup"
        ? f.client.startupReplacement(new AbortController().signal)
        : f.client.refresh(),
    ).rejects.toMatchObject({ code: "cloud.binding_conflict" });
    expect(f.seen).toEqual([]);
    expect((await f.saved()).view.registration.installationId).toBe(id);
  },
);

it.each([408, 429])("keeps waiting after a temporary refusal (%i)", async (code) => {
  const f = await fixture({ startupRenewal: true });
  onTestFinished(() => f.close());
  f.fail("retry", code);
  await expect(f.client.startupReplacement(new AbortController().signal)).rejects.toMatchObject({
    code: "cloud.unavailable",
  });
});

it("skips an unreadable registration at startup", async () => {
  const f = await live();
  await writeFile(f.file, "{");
  await expect(f.client.startupReplacement(new AbortController().signal)).resolves.toBeUndefined();
});

it("reads only the emergency chart for a practice box in safe mode without changing its lease", async () => {
  const f = await fixture({ environment: "test", startupRenewal: true });
  onTestFinished(() => f.close());
  const before = await f.saved();
  f.revoke("practice chart");
  await expect(f.client.startupReplacement(new AbortController().signal)).resolves.toBe(
    "practice chart",
  );
  expect(await f.saved()).toEqual(before);
});
