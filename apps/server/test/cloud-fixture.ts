import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createPublicKey, verify, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";

export type MachineHandler = (
  values: unknown[],
  saved: Record<string, unknown>,
  req: IncomingMessage,
  res: ServerResponse,
  sent: Record<string, unknown>,
) => Promise<void>;

export async function cloudFixture(
  machine?: MachineHandler,
  environment: "test" | "production" = "test",
  accountPairing?: MachineHandler,
) {
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-cloud-client-"));
  const requests: unknown[][] = [];
  let replyPatch: Record<string, unknown> = {};
  let conflict: boolean | "placement_conflict" = false;
  let reject = false;
  let bad = false;
  let approved = false;
  let complete = false;
  let lose = false;
  let unavailable = false;
  let oversized = false;
  let replyBytes = 0;
  let redirect = false;
  const organisationId = randomUUID(),
    legalBusinessId = randomUUID(),
    venueId = randomUUID(),
    installationId = randomUUID();
  let onStatus = async () => {};
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const refuse = (status: number, error: string) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error }));
    };
    if (req.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() !== "application/json")
      return refuse(415, "invalid_input");
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString());
    } catch {
      return refuse(400, "invalid_input");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return refuse(400, "invalid_input");
    const sent = parsed as Record<string, unknown>;
    if (typeof sent.payload !== "string" || typeof sent.signature !== "string")
      return refuse(401, "invalid_proof");
    const { payload, signature } = sent as { payload: string; signature: string };
    const values = JSON.parse(Buffer.from(payload, "base64url").toString()) as string[];
    if (values[0] === "waitron-cloud-machine-v1" && machine) {
      const saved = JSON.parse(await readFile(join(stateDir, "cloud/connection.json"), "utf8"));
      expect(
        verify(
          null,
          Buffer.from(payload, "base64url"),
          createPublicKey({
            key: Buffer.from(saved.publicKey, "base64url"),
            format: "der",
            type: "spki",
          }),
          Buffer.from(signature, "base64url"),
        ),
      ).toBe(true);
      await machine(values, saved, req, res, sent);
      return;
    }
    expect(
      verify(
        null,
        Buffer.from(payload, "base64url"),
        createPublicKey({ key: Buffer.from(values[4]!, "base64url"), format: "der", type: "spki" }),
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    if (
      ["waitron-cloud-pair-v4", "waitron-cloud-pair-v5", "waitron-cloud-pair-demo-v1"].includes(
        values[0]!,
      ) &&
      accountPairing
    ) {
      const saved = JSON.parse(await readFile(join(stateDir, "cloud/connection.json"), "utf8"));
      expect(req.url).toBe(`/api/pairing/${values[2]}`);
      expect(saved.publicKey).toBe(values[4]);
      requests.push(values);
      await accountPairing(values, saved, req, res, sent);
      return;
    }
    const goLive = values[0] === "waitron-cloud-pair-go-live-v1";
    if (!goLive) expect(values[0]).toBe("waitron-cloud-pair-v3");
    expect(req.url).toBe(`/api/pairing/${values[2]}`);
    const saved = JSON.parse(await readFile(join(stateDir, "cloud/connection.json"), "utf8"));
    expect(saved.requestId).toBe(values[3]);
    expect(saved.publicKey).toBe(values[4]);
    requests.push(values);
    if (values[2] === "status") await onStatus();
    if (unavailable) {
      res.writeHead(400);
      res.end('{"error":"pairing_unavailable"}');
      return;
    }
    if (oversized) {
      res.end("x".repeat(20000));
      return;
    }
    if (redirect) {
      res.writeHead(302, { location: "/private" });
      res.end();
      return;
    }
    if (conflict && values[2] === "complete")
      return refuse(409, conflict === true ? "binding_conflict" : conflict);
    if (reject) {
      res.writeHead(503);
      res.end("{}");
      return;
    }
    if (values[2] === "complete") {
      expect(goLive ? values[11] : values.slice(8, 10)).toEqual([organisationId, legalBusinessId]);
      complete = true;
      if (lose) {
        lose = false;
        req.socket.destroy();
        return;
      }
    }
    res.setHeader("Content-Type", "application/json");
    const reply = JSON.stringify({
      requestId: bad ? randomUUID() : values[3],
      venueId: goLive ? values[7] : values[5],
      environment: goLive ? values[5] : values[6],
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      state: complete ? "complete" : approved ? "awaiting_local" : "awaiting_cloud",
      ...(approved
        ? {
            organisationId,
            legalBusinessId,
            organisationName: "Sun Cafe",
            legalBusinessName: "Sol SL",
          }
        : {}),
      ...(complete
        ? { registration: { venueId, installationId, organisationId, legalBusinessId } }
        : {}),
      ...replyPatch,
    });
    res.end(reply + " ".repeat(Math.max(0, replyBytes - Buffer.byteLength(reply))));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("address");
  const origin = `http://127.0.0.1:${address.port}`;
  let storedVenueId: string | null = venueId;
  const options = {
    stateDir,
    origin,
    environment,
    readVenueId: async () => storedVenueId,
    readVenueName: async () => "Bar Pepe",
    recordVenueId: async (id: string) => {
      storedVenueId = id;
    },
    forgetVenueId: async () => {
      storedVenueId = null;
    },
  };
  return {
    stateDir,
    patchReply: (patch: Record<string, unknown>) => {
      replyPatch = patch;
    },
    requests,
    padReply: (bytes: number) => {
      replyBytes = bytes;
    },
    options,
    organisationId,
    legalBusinessId,
    installationId,
    venueId,
    loseCompletion: () => {
      lose = true;
    },
    unavailable: () => {
      unavailable = true;
    },
    available: () => {
      unavailable = false;
    },
    oversized: () => {
      oversized = true;
    },
    redirect: () => {
      redirect = true;
    },
    onStatus: (fn: () => Promise<void>) => {
      onStatus = fn;
    },
    conflict: (value: boolean | "placement_conflict") => {
      conflict = value;
    },
    reject: () => {
      reject = true;
    },
    accept: () => {
      reject = false;
    },
    bad: () => {
      bad = true;
    },
    approve: () => {
      approved = true;
    },
    forgetPairings: () => {
      approved = false;
      complete = false;
    },
    async close() {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
      await rm(stateDir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
