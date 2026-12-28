import { generateNodeKeyPair } from "@waitron/membership";
import { createS3ObjectStore, probeBucket } from "@waitron/stream";
import { createCloudConnection } from "./cloud-client.js";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";

const source = {
  sourceNodeId: randomUUID(),
  pointerSignerPublicKey: generateNodeKeyPair().publicKey,
};
function grant(
  { installationId, venueId }: { installationId: string; venueId: string },
  configurationRevision: number,
  bucket: string,
  sessionToken: string,
  expiresAt: string,
) {
  return {
    installationId,
    venueId,
    streamId: venueId,
    configurationRevision,
    sourceNodeId: source.sourceNodeId,
    bucket: {
      endpoint: "https://storage.test",
      region: "local",
      bucket,
      prefix: "streams/" + venueId + "/",
      accessKeyId: "writer",
      secretAccessKey: "writer-secret",
      sessionToken,
      expiresAt,
    },
  };
}

it("re-reads a conflicting revision and shares fresh access only for the original destination", async () => {
  let attempts = 0;
  let bucket = "venue-one";
  let refusal = 409;
  const f = await installationFixture(async (_v, _saved, req, res) => {
    expect(req.url).toBe("/api/installations/backup-stream-configure");
    attempts++;
    if (refusal) {
      f.patch({ revision: 7 });
      res
        .writeHead(refusal)
        .end(JSON.stringify({ error: refusal === 409 ? "conflict" : "permission_denied" }));
      refusal = 0;
      return;
    }
    res.end(
      JSON.stringify(
        grant(f, 8, bucket, "session-" + attempts, new Date(Date.now() + 30000).toISOString()),
      ),
    );
  });
  try {
    const target = await f.client.configureStream(source);
    expect(target.streamId).toBe(f.venueId);
    expect(
      f.requests
        .filter((v) => v[2] === "backup-stream-configure")
        .map((v) => JSON.parse(String(v[7]))),
    ).toEqual([
      { revision: 0, ...source },
      { revision: 7, ...source },
    ]);
    expect(target.bucket.prefix).toBe("streams/" + f.venueId + "/");
    const credentials = target.bucket.credentials!;
    const pair = await Promise.all([credentials(), credentials()]);
    expect(pair.map((c) => c.sessionToken)).toEqual(["session-3", "session-3"]);
    expect(pair[0].expiration).toBeInstanceOf(Date);
    expect(JSON.stringify(target)).not.toContain("writer-secret");
    expect(await readFile(join(f.stateDir, "cloud/connection.json"), "utf8")).not.toContain(
      "session-3",
    );
    bucket = "another";
    await expect(credentials()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(credentials()).rejects.toMatchObject({ code: "cloud.unavailable" });
    expect(attempts).toBe(4);
    bucket = "venue-one";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61000);
    refusal = 403;
    await expect(credentials()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(credentials()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(probeBucket(createS3ObjectStore(target.bucket))).resolves.toMatchObject({
      ok: false,
      reason: "access_denied",
    });
    expect(attempts).toBe(5);
    vi.setSystemTime(Date.now() + 60000);
    expect((await credentials()).sessionToken).toBe("session-6");
    refusal = 503;
    expect((await credentials()).sessionToken).toBe("session-6");
    expect((await credentials()).sessionToken).toBe("session-6");
    vi.setSystemTime(Date.now() + 31000);
    await expect(credentials()).rejects.toMatchObject({ code: "cloud.unavailable" });
    await expect(probeBucket(createS3ObjectStore(target.bucket))).rejects.toMatchObject({
      code: "backup.stream_request_failed",
      params: { status: null },
    });
    expect(attempts).toBe(7);
  } finally {
    vi.useRealTimers();
    await f.close();
  }
});

it("keeps a valid fifteen-minute grant in memory and rejects a different venue or stale grant", async () => {
  let patch: Record<string, unknown> = {};
  let expiresAt = new Date(Date.now() + 900000).toISOString();
  const f = await installationFixture(async (_v, _saved, _req, res) => {
    res.end(JSON.stringify({ ...grant(f, 1, "venue-one", "first", expiresAt), ...patch }));
  });
  try {
    const { bucket } = await f.client.configureStream(source);
    expect(await bucket.credentials!()).toMatchObject({
      sessionToken: "first",
      expiration: new Date(expiresAt),
    });
    expect(f.requests.filter((v) => v[2] === "backup-stream-configure")).toHaveLength(1);
    patch = { venueId: randomUUID() };
    await expect(f.client.configureStream(source)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    patch = {};
    expiresAt = new Date(Date.now() + 905000).toISOString();
    await expect(f.client.configureStream(source)).resolves.toMatchObject({ streamId: f.venueId });
    expiresAt = new Date(Date.now() + 920000).toISOString();
    await expect(f.client.configureStream(source)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
    expiresAt = new Date(0).toISOString();
    await expect(f.client.configureStream(source)).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  } finally {
    await f.close();
  }
});

it.each(["revoked", "invalid proof", "configure denied", "offline"])(
  "distinguishes a Cloud refusal from no answer at renewal and startup: %s",
  async (failure) => {
    let denied = false;
    const f = await installationFixture(async (_v, _saved, _req, res) => {
      if (denied) res.writeHead(401).end(JSON.stringify({ error: "invalid_proof" }));
      else
        res.end(
          JSON.stringify(
            grant(f, 0, "venue-one", "first", new Date(Date.now() + 30000).toISOString()),
          ),
        );
    });
    try {
      const { bucket } = await f.client.configureStream(source);
      if (failure === "revoked") f.revoke();
      if (failure === "invalid proof") f.fail("invalid_proof");
      if (failure === "configure denied") denied = true;
      if (failure === "offline") f.offline();
      const probe = probeBucket(createS3ObjectStore(bucket));
      if (failure === "offline") {
        await expect(probe).rejects.toMatchObject({ params: { status: null } });
        await expect(f.client.configureStream(source)).rejects.not.toHaveProperty("$metadata");
      } else {
        await expect(probe).resolves.toMatchObject({ ok: false, reason: "access_denied" });
        await expect(f.client.configureStream(source)).rejects.toMatchObject({
          $metadata: { httpStatusCode: 403 },
        });
      }
    } finally {
      await f.close();
    }
  },
);

it("does not report a Cloud refusal before the box has connected", async () => {
  const f = await installationFixture(undefined, { unpaired: true });
  try {
    await expect(f.client.configureStream(source)).rejects.not.toHaveProperty("$metadata");
  } finally {
    await f.close();
  }
});

it("resumes the running copy after the same venue reconnects", async () => {
  let token = "first";
  const f = await installationFixture(async (_v, saved, _req, res) => {
    const { registration } = saved.view as { registration: Parameters<typeof grant>[0] };
    res.end(
      JSON.stringify(
        grant(registration, 0, "venue-one", token, new Date(Date.now() + 30000).toISOString()),
      ),
    );
  });
  const restarts: Array<() => ReturnType<typeof f.client.configureStream>> = [];
  const client = createCloudConnection({
    ...f.options,
    onStreamReconnect: () => {
      restarts.push(() => client.configureStream(source));
    },
  });
  try {
    const original = await client.configureStream(source);
    expect((await original.bucket.credentials!()).sessionToken).toBe("first");
    f.revoke();
    expect((await client.refresh()).installation?.state).toBe("revoked");
    f.acceptAgain();
    const request = await client.start(false, async () => {});
    f.approve();
    await client.check();
    const { venueId, organisationId, legalBusinessId } = f;
    const installationId = randomUUID();
    f.patchReply({ registration: { venueId, installationId, organisationId, legalBusinessId } });
    expect(restarts).toHaveLength(0);
    token = "reconnected";
    await client.complete(
      { requestId: request.requestId!, organisationId, legalBusinessId },
      async () => {},
    );
    await client.refresh();
    expect(restarts).toHaveLength(1);
    const resumed = await restarts[0]!();
    await expect(resumed.bucket.credentials!()).resolves.toMatchObject({ sessionToken: token });
    await expect(original.bucket.credentials!()).rejects.toMatchObject({
      code: "cloud.unavailable",
    });
  } finally {
    await f.close();
  }
});
