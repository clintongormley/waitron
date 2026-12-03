import { encodePlannedHandoverConfirmation } from "@waitron/contract";
import {
  readCloudVenueId,
  readNodeMembership,
  withNodeTransaction,
  type Database,
  type NodeDatabase,
} from "@waitron/db";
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
import { readCloudHandoverSource } from "./cloud-client.js";
import { readCloudHandoverKeys, type CloudHandoverKeys } from "./cloud-handover-keys.js";
import { signCloudPayload } from "./cloud-signed-request.js";
import { HANDOVER_EVENT } from "./handover-store.js";

const clock = bootReader();
const HOLD_MS = 20_000;

export async function confirmCloudHandover(
  deps: {
    db: Database;
    node: NodeDatabase;
    nodeId: string;
    stateDir?: string;
    cloudOrigin?: string;
  },
  successorNodeId: string,
  query: { operationId: string; nonce: string; cloudKeys: CloudHandoverKeys },
) {
  const { db, node, nodeId, stateDir, cloudOrigin: origin } = deps;
  if (!stateDir || !origin || !isOperationId(successorNodeId)) refuseRequest("purpose");
  const { nonce: challengeNonce, operationId, cloudKeys } = query;
  const venueId = await readCloudVenueId(db);
  const source = venueId && (await readCloudHandoverSource(stateDir, origin, venueId));
  if (!source || !venueId) refuseRequest("purpose");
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
    const boot = clock.readBoot();
    await appendHandoverEventTx(tx, {
      nodeId,
      operationId,
      kind: "cloud_handover_hold",
      envelope: null,
      detail: {
        challengeNonce,
        bootId: boot.id,
        untilMs: (boot.id === null ? performance.now() : boot.ms) + HOLD_MS,
      },
    });
  });
  const bytes = encodePlannedHandoverConfirmation({
    origin,
    venueId,
    sourceInstallationId: source.installationId,
    operationId,
    successorNodeId,
    challengeNonce,
    ...cloudKeys,
  });
  return {
    payload: bytes.toString("base64url"),
    signature: signCloudPayload(bytes, source.privateKey),
  };
}
