import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { onTestFinished } from "vitest";
import { createCloudConnection } from "../src/cloud-client.js";
import { createCloudReplacement } from "../src/cloud-replacement.js";
import { liveState } from "../src/testing/recovery-verification-target.js";
import { installationFixture } from "./cloud-installation-fixture.js";

const newKey = () => randomBytes(32).toString("base64");

/** A box restored from Waitron Cloud, and a Cloud whose placement the old box still holds. */
export async function restoredBox({
  environment = "test",
  sameMachine = false,
  connected = false,
}: { environment?: "test" | "production"; sameMachine?: boolean; connected?: boolean } = {}) {
  const boxKey = newKey();
  const placed = { installationId: randomUUID(), key: sameMachine ? boxKey : newKey() };
  const named = new Set<string>();
  const tunnelAnswers: number[] = [];
  const replacements: string[] = [];
  let approved = false;
  const remoteAccess = () =>
    placed.installationId === cloud.installationId
      ? {
          state: "provisioning" as const,
          configuration: {
            version: 1,
            installationId: cloud.installationId,
            venueId: cloud.venueId,
            cellId: "11111111-1111-4111-8111-111111111111",
            address: "10.77.17.2",
            port: 443,
            peerPublicKey: placed.key,
            gatewayPublicKey: "A".repeat(43) + "=",
            endpoint: "gateway.example.test:51820",
            staffHostname: `staff-v-${cloud.venueId}.cell.example.test`,
            publicHostname: `v-${cloud.venueId}.cell.example.test`,
          },
        }
      : { state: "unconfigured" as const, configuration: {} };
  const cloud = await installationFixture(undefined, {
    environment,
    unpaired: !connected,
    remoteAccess,
    // Cloud keeps a placement on its key, and refuses another box a key already used or named.
    tunnel: async (values, saved, _req, res) => {
      const { peerPublicKey } = JSON.parse(String(values[7])) as { peerPublicKey: string };
      const refused =
        placed.installationId === cloud.installationId
          ? placed.key !== peerPublicKey
          : placed.key === peerPublicKey || named.has(peerPublicKey);
      tunnelAnswers.push(refused ? 409 : 200);
      if (refused) {
        res.writeHead(409);
        res.end(JSON.stringify({ error: "placement_conflict" }));
        return;
      }
      placed.installationId = cloud.installationId;
      placed.key = peerPublicKey;
      const { view } = (
        saved as unknown as { lifecycle: { view: { services: { service: string }[] } } }
      ).lifecycle;
      res.end(
        JSON.stringify({
          ...view,
          services: view.services
            .filter((s) => s.service !== "content_translation")
            .map((s) => (s.service === "remote_access" ? { ...s, ...remoteAccess() } : s)),
        }),
      );
    },
  });
  onTestFinished(() => cloud.close());
  const { stateDir, origin } = cloud.options;
  const directory = join(stateDir, "tunnel");
  await mkdir(directory);
  await writeFile(join(directory, "public-key"), boxKey + "\n");
  const nodeId = randomUUID(),
    oldInstallationId = randomUUID();
  const deployment = environment === "production" ? "production" : "preproduction";
  const restored = {
    ...liveState(cloud.venueId, nodeId, "a".repeat(64), new Date().toISOString()),
    origin,
    environment: deployment,
    phase: "reported",
  };
  await mkdir(join(stateDir, "cloud"), { recursive: true });
  await writeFile(join(stateDir, "cloud/recovery.json"), JSON.stringify(restored), { mode: 0o600 });
  const connection = createCloudConnection({ ...cloud.options, tunnelDir: directory });
  const replacement = createCloudReplacement({
    stateDir,
    origin,
    environment: deployment,
    nodeId,
    connection,
    tunnelDir: directory,
    fetch: (async (url: string, init: RequestInit) => {
      const { payload } = JSON.parse(String(init.body)) as { payload: string };
      const sent = JSON.parse(Buffer.from(payload, "base64url").toString()) as string[];
      const key = sent[7]!;
      replacements.push(new URL(url).pathname.split("/").at(-1)!);
      if (placed.installationId !== cloud.installationId && placed.key === key)
        return Response.json({ error: "replacement_unavailable" }, { status: 409 });
      named.add(key);
      if (approved) {
        placed.installationId = cloud.installationId;
        placed.key = key;
      }
      return Response.json({
        requestId: restored.requestId,
        pointId: null,
        venueId: cloud.venueId,
        oldInstallationId,
        nodeId,
        environment,
        publicKey: sent[6],
        peerPublicKey: key,
        state: approved ? "complete" : "awaiting_owner",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        organisationName: "Sun Cafe",
        legalBusinessName: "Sol SL",
        registration: approved
          ? {
              venueId: cloud.venueId,
              installationId: cloud.installationId,
              organisationId: cloud.organisationId,
              legalBusinessId: cloud.legalBusinessId,
            }
          : null,
      });
    }) as typeof fetch,
  });
  return {
    cloud,
    connection,
    replacement,
    directory,
    placed,
    /** The reconnection requests, and the pairing starts, that reached Cloud. */
    replacements,
    pairingStarts: () => cloud.pairingRequests.filter((values) => values[2] === "start").length,
    tunnelAnswers,
    replacementFile: join(stateDir, "cloud/replacement.json"),
    approve: () => {
      approved = true;
    },
    /** Approves the pairing by code in Cloud and here, then lets the box place its key. */
    finishPairing: async () => {
      cloud.approve();
      const { requestId } = await connection.check();
      const { organisationId, legalBusinessId } = cloud;
      await connection.complete(
        { requestId: requestId!, organisationId, legalBusinessId },
        async () => {},
      );
    },
    tunnelSettings: async () =>
      JSON.parse(await readFile(join(directory, "peer.json"), "utf8")) as { address: string },
  };
}
