import { encodePlannedHandoverConfirmation } from "@waitron/contract";
import { readNodeMembership, withNodeTransaction } from "@waitron/db";
import { isOperationId, refuseRequest } from "@waitron/handover";
import { servingPrimaryNodeId } from "@waitron/membership";
import {
  appendHandoverEventTx,
  readHandoverEvent,
  readHandoverEvents,
  readHandoverOperation,
  readHandoverRestriction,
} from "@waitron/node-db";
import { bootReader } from "./boot-reader.js";
import type { CloudConnection } from "./cloud-client.js";
import type { PeerStatusApiDeps } from "./peer-status-api.js";
import { readCloudHandoverKeys, type CloudHandoverKeys } from "./cloud-handover-keys.js";
import { HANDOVER_EVENT } from "./handover-store.js";

const clock = bootReader();
const HOLD_MS = 20_000;

export async function confirmCloudHandover(
  { db, node, nodeId }: PeerStatusApiDeps,
  successorNodeId: string,
  {
    operationId,
    nonce: challengeNonce,
    cloudKeys,
  }: { operationId: string; nonce: string; cloudKeys: CloudHandoverKeys },
  readCloudSource?: CloudConnection["plannedHandoverSource"],
) {
  if (!isOperationId(successorNodeId)) refuseRequest("purpose");
  const source = await readCloudSource?.();
  if (!source) refuseRequest("purpose");
  const held = await readNodeMembership(db);
  if (
    held === null ||
    held.signerNodeId !== successorNodeId ||
    servingPrimaryNodeId(held) !== successorNodeId
  ) {
    refuseRequest("membership");
  }
  await withNodeTransaction(node, async (tx) => {
    const restriction = await readHandoverRestriction(tx, nodeId);
    const operation = await readHandoverOperation(tx, nodeId, operationId);
    if (
      restriction?.kind !== "handed-over" ||
      restriction.operationId !== operationId ||
      restriction.successorNodeId !== successorNodeId ||
      held.body.term <= restriction.membershipTerm ||
      operation?.scenario !== "controlled" ||
      operation.role !== "source" ||
      operation.sourceNodeId !== nodeId ||
      operation.destinationNodeId !== successorNodeId
    ) {
      refuseRequest("operationId");
    }
    const acceptance = await readHandoverEvent(
      tx,
      nodeId,
      operationId,
      HANDOVER_EVENT.filingRelinquished,
    );
    const accepted = readCloudHandoverKeys(acceptance?.detail.cloudKeys);
    if (
      accepted?.successorCloudPublicKey !== cloudKeys.successorCloudPublicKey ||
      accepted.successorTunnelPublicKey !== cloudKeys.successorTunnelPublicKey
    )
      refuseRequest("cloudKeys");
    const holds = await readHandoverEvents(tx, nodeId, operationId, "cloud_handover_hold");
    if (holds.some(({ detail }) => detail.challengeNonce === challengeNonce)) return;
    const { id: bootId, ms } = clock.readBoot();
    await appendHandoverEventTx(tx, {
      nodeId,
      operationId,
      kind: "cloud_handover_hold",
      envelope: null,
      detail: {
        challengeNonce,
        bootId,
        untilMs: (bootId === null ? performance.now() : ms) + HOLD_MS,
      },
    });
  });
  const bytes = encodePlannedHandoverConfirmation({
    origin: source.origin,
    venueId: source.venueId,
    sourceInstallationId: source.sourceInstallationId,
    operationId,
    successorNodeId,
    challengeNonce,
    ...cloudKeys,
  });
  return {
    payload: bytes.toString("base64url"),
    signature: source.sign(bytes),
  };
}
