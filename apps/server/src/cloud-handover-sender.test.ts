import { generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodePlannedHandoverConfirmation, verifyMachine } from "@waitron/contract";
import { expect, it, onTestFinished, vi } from "vitest";
import { keepCloudHandoverKeys } from "./cloud-handover-keys.js";

async function setup() {
  const { createCloudHandoverSender } = await import("./cloud-handover-sender.js");
  const directory = await mkdtemp(join(tmpdir(), "waitron-cloud-move-"));
  onTestFinished(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true });
  });
  const path = join(directory, "cloud-keys.json");
  const origin = "https://cloud.example.test";
  const operationId = randomUUID(),
    venueId = randomUUID(),
    successorNodeId = randomUUID();
  const sourceInstallationId = randomUUID(),
    installationId = randomUUID();
  const successorTunnelPublicKey = randomBytes(32).toString("base64");
  const keys = await keepCloudHandoverKeys(directory, {
    sourceInstallationId,
    successorTunnelPublicKey,
  });
  const nonce = randomBytes(32).toString("base64url");
  const source = generateKeyPairSync("ed25519");
  const payload = encodePlannedHandoverConfirmation({
    origin,
    venueId,
    operationId,
    successorNodeId,
    sourceInstallationId,
    challengeNonce: nonce,
    ...keys,
  });
  const confirmation = {
    payload: payload.toString("base64url"),
    signature: sign(null, payload, source.privateKey).toString("base64url"),
  };
  const placement = {
    installationId,
    venueId,
    cellId: randomUUID(),
    port: 443,
    address: "10.77.17.2",
    peerPublicKey: successorTunnelPublicKey,
    gatewayPublicKey: randomBytes(32).toString("base64"),
    endpoint: "gateway.example.test:51820",
    staffHostname: "staff.example.test",
    publicHostname: "menu.example.test",
  };
  let elapsed = 0,
    eligible = true,
    liveKey = successorTunnelPublicKey;
  const confirm = vi.fn(async () => confirmation);
  const target = { path, venueId, operationId, successorNodeId, keys, confirm };
  const adopt = vi.fn(async () => true);
  const log = vi.fn();
  const readTarget = vi.fn(async () => (eligible ? target : undefined));
  const dependencies = {
    origin,
    readTarget,
    tunnelKey: async () => liveKey,
    adopt,
    log,
    now: () => elapsed,
  };
  const posts: { url: string; id: string; body: unknown }[] = [];
  const challengePath = origin + "/api/installations/planned-handover/challenge";
  const movePath = origin + "/api/installations/planned-handover";
  const readAttempt = async () => JSON.parse(await readFile(path, "utf8"));
  const request = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const claims = verifyMachine(
      JSON.parse(String(init?.body)),
      keys.successorCloudPublicKey,
      origin,
      "planned-handover",
      Date.now(),
    );
    expect(claims.installationId).toBe(sourceInstallationId);
    expect(claims.lease).toBe("");
    posts.push({ url: String(url), id: claims.operationId, body: JSON.parse(claims.body) });
    expect((await readAttempt()).attempted).toBe(true);
    if (url === challengePath) return Response.json({ nonce });
    expect(url).toBe(movePath);
    expect((await readAttempt()).confirmation).toEqual(confirmation);
    return Response.json({ installationId, venueId, placement });
  });
  const makeSender = () => createCloudHandoverSender(dependencies);
  const pass = makeSender();
  const signal = new AbortController().signal;
  return {
    path,
    readAttempt,
    readTarget,
    request,
    pass: () => pass(signal),
    makeSender: () => {
      const sender = makeSender();
      return () => sender(signal);
    },
    advance: (delta: number) => {
      elapsed += delta;
    },
    movePath,
    keys,
    installationId,
    venueId,
    placement,
    posts,
    confirm,
    confirmation,
    adopt,
    log,
    stop: () => {
      eligible = false;
    },
    resume: () => {
      eligible = true;
    },
    switchKey: () => {
      liveKey = randomBytes(32).toString("base64");
    },
  };
}

it("sends the signed Cloud challenge and exact source confirmation, then removes the staged key after adoption", async () => {
  const f = await setup();
  await f.pass();
  expect(f.posts.map(({ body }) => body)).toEqual([
    ["planned-handover-challenge", f.keys.successorCloudPublicKey],
    ["planned-handover-submit", f.confirmation],
  ]);
  expect(new Set(f.posts.map(({ id }) => id)).size).toBe(2);
  expect(f.adopt).toHaveBeenCalledOnce();
  await expect(readFile(f.path)).rejects.toMatchObject({ code: "ENOENT" });
});

it.each(["inactive", "changed key"])("sends no challenge for %s", async (reason) => {
  const f = await setup();
  if (reason === "inactive") f.stop();
  if (reason === "changed key") f.switchKey();
  await f.pass();
  expect(f.request).not.toHaveBeenCalled();
});

it("leaves a corrupt staging file untouched and starts no Cloud move", async () => {
  const f = await setup();
  const torn = '{"sourceInstallationId":';
  await writeFile(f.path, torn);

  await f.pass();

  expect(f.request).not.toHaveBeenCalled();
  expect(await readFile(f.path, "utf8")).toBe(torn);
});

it("starts no Cloud move from a staging file for a different tunnel key", async () => {
  const f = await setup();
  const staged = {
    ...(await f.readAttempt()),
    successorTunnelPublicKey: randomBytes(32).toString("base64"),
  };
  await writeFile(f.path, JSON.stringify(staged));

  await f.pass();

  expect(f.request).not.toHaveBeenCalled();
  expect(await f.readAttempt()).toEqual(staged);
});

it("replays the saved confirmation after a temporary HTTP failure", async () => {
  const f = await setup();
  const handle = f.request.getMockImplementation()!;
  let unavailable = true;
  f.request.mockImplementation(async (url, init) => {
    const response = await handle(url, init);
    if (url !== f.movePath || !unavailable) return response;
    unavailable = false;
    return new Response(null, { status: 503 });
  });

  await f.pass();
  expect((await f.readAttempt()).confirmation).toEqual(f.confirmation);
  expect(f.adopt).not.toHaveBeenCalled();
  expect(f.log).toHaveBeenCalledWith(
    "warn",
    "cloud.planned_handover_failed",
    expect.objectContaining({ reason: "submit_unconfirmed" }),
  );

  f.advance(14_999);
  await f.pass();
  expect(f.posts).toHaveLength(2);
  f.advance(1);
  await f.pass();
  expect(f.posts.map(({ body }) => body)).toEqual([
    ["planned-handover-challenge", f.keys.successorCloudPublicKey],
    ["planned-handover-submit", f.confirmation],
    ["planned-handover-submit", f.confirmation],
  ]);
  expect(f.adopt).toHaveBeenCalledOnce();
  await expect(readFile(f.path)).rejects.toMatchObject({ code: "ENOENT" });
});

it("stops at the Cloud challenge when the staged signing key no longer matches", async () => {
  const f = await setup();
  const state = await f.readAttempt();
  const wrong = generateKeyPairSync("ed25519").privateKey.export({
    format: "der",
    type: "pkcs8",
  });
  await writeFile(
    f.path,
    JSON.stringify({ ...state, cloudPrivateKey: wrong.toString("base64url") }),
  );
  await f.pass();
  expect(f.request).toHaveBeenCalledOnce();
  expect(f.confirm).not.toHaveBeenCalled();
  expect(f.log).toHaveBeenCalledWith(
    "warn",
    "cloud.planned_handover_failed",
    expect.objectContaining({ reason: "challenge_unavailable" }),
  );
});

it.each(["lost challenge", "source refusal", "wrong confirmation", "late confirmation"])(
  "leaves reconnection to the Cloud owner without another challenge after %s",
  async (reason) => {
    const f = await setup();
    if (reason === "lost challenge") f.request.mockRejectedValueOnce(new Error("lost reply"));
    if (reason === "source refusal") f.confirm.mockRejectedValueOnce(new Error("refused"));
    if (reason === "wrong confirmation")
      f.confirm.mockResolvedValueOnce({ ...f.confirmation, payload: "bad" });
    if (reason === "late confirmation")
      f.confirm.mockImplementationOnce(async () => {
        f.advance(10_000);
        return f.confirmation;
      });
    await f.pass();
    f.advance(60_000);
    await f.makeSender()();
    expect(f.request).toHaveBeenCalledTimes(1);
    expect(f.adopt).not.toHaveBeenCalled();
    expect(f.log).toHaveBeenCalled();
  },
);

it("does not ask the former box to confirm without a Cloud challenge", async () => {
  const f = await setup();
  f.request.mockResolvedValueOnce(Response.json({}));
  await f.pass();
  expect(f.confirm).not.toHaveBeenCalled();
  expect(f.request).toHaveBeenCalledOnce();
  expect((await f.readAttempt()).confirmation).toBeUndefined();
});

it("does not submit later when authority is lost before the first submit", async () => {
  const f = await setup();
  f.confirm.mockImplementationOnce(async () => {
    f.stop();
    return f.confirmation;
  });
  await f.pass();
  f.resume();
  f.advance(60_000);
  await f.pass();
  expect(f.posts).toHaveLength(1);
  expect(f.adopt).not.toHaveBeenCalled();
  expect((await f.readAttempt()).confirmation).toBeUndefined();
});

it("does not mistake an interrupted authority check for an attempted submit after restart", async () => {
  const f = await setup();
  f.confirm.mockImplementationOnce(async () => {
    f.readTarget.mockRejectedValueOnce(new Error("interrupted before submit"));
    return f.confirmation;
  });
  await expect(f.pass()).rejects.toThrow("interrupted before submit");
  const restarted = f.makeSender();
  f.advance(60_000);
  await restarted();
  expect(f.posts).toHaveLength(1);
  expect(f.adopt).not.toHaveBeenCalled();
});

it("reports a refused adoption and keeps the confirmation for a later renewal", async () => {
  const f = await setup();
  f.adopt.mockResolvedValueOnce(false);
  await f.pass();
  expect(f.log).toHaveBeenCalledWith(
    "warn",
    "cloud.planned_handover_failed",
    expect.objectContaining({ reason: "adoption_refused" }),
  );
  expect((await f.readAttempt()).confirmation).toEqual(f.confirmation);
});

it("reports that a saved connection's staged key could not be removed", async () => {
  const f = await setup();
  f.adopt.mockImplementationOnce(async () => {
    await rm(f.path);
    await mkdir(f.path);
    return true;
  });
  await f.pass();
  expect(f.log).toHaveBeenCalledWith(
    "warn",
    "cloud.planned_handover_failed",
    expect.objectContaining({ reason: "staged_key_cleanup_failed" }),
  );
});

it("does not submit again after Cloud definitively refuses the move", async () => {
  const f = await setup();
  const respond = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (url, init) =>
    url === f.movePath ? new Response(null, { status: 409 }) : respond(url, init),
  );
  await f.pass();
  f.advance(60_000);
  await f.pass();
  expect(f.request).toHaveBeenCalledTimes(2);
  expect(f.adopt).not.toHaveBeenCalled();
  expect((await f.readAttempt()).confirmation).toBeUndefined();
});

it("replays the exact confirmation after restart, expiry and Retry-After with new outer request IDs", async () => {
  const f = await setup();
  const handle = f.request.getMockImplementation()!;
  let lose = true,
    limited = true;
  f.request.mockImplementation(async (url, init) => {
    const response = await handle(url, init);
    if (url === f.movePath && lose) {
      lose = false;
      throw new Error("lost reply");
    }
    if (url === f.movePath && limited) {
      limited = false;
      return new Response(null, { status: 429, headers: { "Retry-After": "120" } });
    }
    return response;
  });
  await f.pass();
  const restarted = f.makeSender();
  f.advance(14_999);
  await restarted();
  expect(f.posts).toHaveLength(2);
  f.advance(1);
  await restarted();
  f.advance(119_999);
  await restarted();
  expect(f.posts).toHaveLength(3);
  f.advance(1);
  await restarted();
  expect(f.posts.slice(1).map(({ body }) => body)).toEqual(
    Array(3).fill(["planned-handover-submit", f.confirmation]),
  );
  expect(new Set(f.posts.map(({ id }) => id)).size).toBe(4);
  expect(f.confirm).toHaveBeenCalledOnce();
  expect(f.adopt).toHaveBeenCalledOnce();
});

it("resends after failed renewal and stops before submit once the box has another connection", async () => {
  const f = await setup();
  f.adopt.mockRejectedValueOnce(new Error("renewal refused"));
  await f.pass();
  f.advance(15_000);
  f.stop();
  await f.pass();
  expect(f.posts).toHaveLength(2);
  expect(f.adopt).toHaveBeenCalledOnce();
  expect((await f.readAttempt()).confirmation).toEqual(f.confirmation);
  f.resume();
  await f.pass();
  expect(f.posts.slice(1).map(({ body }) => body)).toEqual(
    Array(2).fill(["planned-handover-submit", f.confirmation]),
  );
  expect(f.adopt).toHaveBeenCalledTimes(2);
});

it.each([
  ["a different tunnel key", { peerPublicKey: randomBytes(32).toString("base64") }, {}],
  ["a different venue", {}, { venueId: randomUUID() }],
])("rejects a move reply for %s without adopting it", async (_reason, placement, reply) => {
  const f = await setup();
  const handle = f.request.getMockImplementation()!;
  f.request.mockImplementation(async (url, init) => {
    const response = await handle(url, init);
    return url === f.movePath
      ? Response.json({
          installationId: f.installationId,
          venueId: f.venueId,
          placement: { ...f.placement, ...placement },
          ...reply,
        })
      : response;
  });
  await f.pass();
  expect(f.adopt).not.toHaveBeenCalled();
});
