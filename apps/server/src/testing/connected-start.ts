import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, onTestFinished, vi } from "vitest";
import { installationFixture } from "../../test/cloud-installation-fixture.js";
import { createCloudConnection } from "../cloud-client.js";

export async function connectedStart(
  nodeId: string = randomUUID(),
  confirmedBy: string = randomUUID(),
  fixture?: Parameters<typeof installationFixture>[1],
) {
  const f = await installationFixture(undefined, fixture);
  onTestFinished(() => f.close());
  await f.client.refresh();
  const file = join(f.stateDir, "cloud/connection.json");
  const original = await readFile(file, "utf8");
  const practice = JSON.parse(original);
  const tunnelDir = join(f.stateDir, "tunnel");
  await mkdir(tunnelDir);
  const tunnelPublicKey = Buffer.alloc(32, 3).toString("base64");
  await writeFile(join(tunnelDir, "public-key"), tunnelPublicKey);
  const options = { ...f.options, tunnelDir };
  const client = createCloudConnection(options);
  const { registration } = practice.view;
  const request = {
    nodeId,
    confirmedBy,
    registration,
    business: { country: "ES", taxId: "B12345674", legalName: "Oak Ltd" },
  };
  const start = () => client.startGoLive(request, new AbortController().signal);
  const reply = {
    organisationId: f.organisationId,
    legalBusinessId: f.legalBusinessId,
    organisationName: "Cafe",
    legalBusinessName: "Cafe Ltd",
    state: "awaiting_local",
    environment: "production",
    venueId: f.venueId,
    expiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  const sent: { payload: string; signature: string; sourceSignature?: string }[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    sent.push(body);
    const requestId = JSON.parse(Buffer.from(body.payload, "base64url").toString())[3];
    return Response.json({ requestId, ...reply });
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
  return {
    file,
    tunnelDir,
    restoreFetch: () => spy.mockRestore(),
    start,
    options,
    request,
    client,
    reply,
    sent,
    practice,
    nodeId,
    confirmedBy,
    tunnelPublicKey,
    registration,
    unchanged: async () => expect(await readFile(file, "utf8")).toBe(original),
  };
}
