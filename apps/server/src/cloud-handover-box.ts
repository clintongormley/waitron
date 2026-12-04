import { join } from "node:path";
import type { KeyRing } from "@waitron/credentials";
import { readNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import { ACTIVATED_OR_LATER, readHandoverActivation } from "@waitron/handover";
import { servingPrimaryNodeId } from "@waitron/membership";
import { readOpenHandoverOperation } from "@waitron/node-db";
import { codeOf } from "@waitron/server-kit";
import { HANDOVER_DIR } from "@waitron/store";
import { postToBox } from "./boot-peer-check.js";
import { emergencyCloudMove } from "./cloud-emergency-handover.js";
import type { CloudConnection } from "./cloud-client.js";
import { readCloudHandoverKeys } from "./cloud-handover-keys.js";
import { createCloudHandoverSender, type PlannedCloudTarget } from "./cloud-handover-sender.js";
import { readTunnelPublicKey } from "./cloud-tunnel.js";
import { isOperationsBinding, type AcceptanceBody } from "./handover-acceptance.js";
import { handoverSourceAddress, type ChartPost } from "./handover-activation.js";
import { signAsThisBox } from "./handover-signing.js";
import { findHandoverEnvelope, HANDOVER_EVENT } from "./handover-store.js";
import type { Logger } from "./logger.js";

export function cloudMove(
  deps: { db: Database; node: NodeDatabase; nodeId: string; ring: KeyRing },
  {
    config,
    chartPost,
    log,
    cloudConnection: cloud,
    cloudPrimary: isPrimary,
  }: {
    config: { stateDir: string; tunnelControlDir?: string; environment: string };
    chartPost: Pick<ChartPost, "settled">;
    log: Logger;
    cloudConnection: CloudConnection;
    cloudPrimary: () => boolean;
  },
) {
  const { tunnelControlDir } = config;
  if (config.environment !== "preproduction" || !tunnelControlDir) return;
  const { db, node, nodeId } = deps;
  const send = createCloudHandoverSender({
    origin: cloud.plannedHandoverOrigin,
    tunnelKey: () => readTunnelPublicKey(tunnelControlDir),
    adopt: cloud.adoptPlannedHandover,
    log,
    async readTarget(): Promise<PlannedCloudTarget | undefined> {
      const venueId = await cloud.plannedHandoverVenue();
      if (!venueId) return;
      const operation = await readOpenHandoverOperation(node, nodeId);
      if (
        operation?.role !== "destination" ||
        operation.scenario !== "controlled" ||
        operation.destinationNodeId !== nodeId ||
        !ACTIVATED_OR_LATER.includes(operation.state)
      )
        return;
      const { operationId, sourceNodeId } = operation;
      const activated = await readHandoverActivation(db, operationId);
      const chart = await readNodeMembership(db);
      if (
        activated?.scenario !== "controlled" ||
        activated.sourceNodeId !== sourceNodeId ||
        activated.destinationNodeId !== nodeId ||
        chart?.signerNodeId !== nodeId ||
        servingPrimaryNodeId(chart) !== nodeId
      )
        return;
      const acceptance = await findHandoverEnvelope(deps, operationId, HANDOVER_EVENT.copyAccepted);
      if (acceptance === null) return;
      const { body } = JSON.parse(acceptance) as { body: AcceptanceBody };
      const keys = readCloudHandoverKeys(body.cloudKeys);
      if (!keys || !isOperationsBinding(body.binding, operation) || !isPrimary()) return;
      return {
        path: join(config.stateDir, HANDOVER_DIR, operationId, "cloud-keys.json"),
        venueId,
        operationId,
        successorNodeId: nodeId,
        keys,
        async confirm(nonce) {
          const source = chart.body.nodes.find(({ nodeId }) => nodeId === sourceNodeId);
          const address = await handoverSourceAddress(deps, sourceNodeId, source?.contactUrl);
          if (!address?.base.startsWith("https:")) throw new Error();
          const query = await signAsThisBox(deps, "query", {
            purpose: "cloud-handover",
            operationId,
            nonce,
            atMs: Date.now(),
            ...keys,
          });
          const answer = await postToBox(
            { timeoutMs: 4000, authorityOf: () => address.ca },
            sourceNodeId,
            `${address.base}/api/node/peer-status`,
            JSON.stringify(query),
            { maxBytes: 4096 },
          );
          if (answer.status !== 200) throw new Error();
          return JSON.parse(answer.text);
        },
      };
    },
  });
  const emergency = emergencyCloudMove(
    deps,
    config.stateDir,
    tunnelControlDir,
    cloud,
    isPrimary,
    log,
  );
  return async (signal: AbortSignal) => {
    await chartPost.settled;
    await emergency(signal).catch((error: unknown) => {
      if (!signal.aborted)
        log("warn", "cloud.emergency_handover_failed", { errorCode: codeOf(error) });
    });
    await send(signal);
  };
}
