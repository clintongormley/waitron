import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { EMERGENCY_CHART_MAX_BYTES, encodeEmergencyHandover } from "@waitron/contract";
import { readNodeMembership, type Database, type NodeDatabase } from "@waitron/db";
import { ACTIVATED_OR_LATER, readHandoverActivation } from "@waitron/handover";
import { isFencedStanding, standingOf } from "@waitron/membership";
import { readHandoverOperation, readOpenHandoverOperation } from "@waitron/node-db";
import { writeFileDurable } from "@waitron/provisioning";
import { CLOUD_EMERGENCY_SPARE_FILE } from "@waitron/store";
import type { CloudConnection } from "./cloud-client.js";
import { readStagedEmergencySpare } from "./cloud-emergency-spare.js";
import {
  cloudHandoverRetryMs,
  isCloudHandoverRefusal,
  successorInstallationId,
} from "./cloud-handover-sender.js";
import { postCloudInstallation, readInstallationReply } from "./cloud-installation.js";
import { readTunnelPublicKey } from "./cloud-tunnel.js";
import type { Logger } from "./logger.js";

export function emergencyCloudMove(
  { db, node, nodeId }: { db: Database; node: NodeDatabase; nodeId: string },
  stateDir: string,
  tunnelDir: string,
  cloud: Pick<
    CloudConnection,
    "plannedHandoverOrigin" | "plannedHandoverVenue" | "adoptPlannedHandover"
  >,
  isPrimary: () => boolean,
  log: Logger,
) {
  const path = join(stateDir, CLOUD_EMERGENCY_SPARE_FILE);
  return async (signal: AbortSignal) => {
    if (!isPrimary() || signal.aborted) return;
    const staged = await readStagedEmergencySpare(path);
    if (
      !staged ||
      staged.refused ||
      (staged.retryAt ?? 0) > Date.now() ||
      staged.nodeId !== nodeId ||
      staged.origin !== cloud.plannedHandoverOrigin
    )
      return;
    const { sourceNodeId, sourceInstallationId, origin, venueId, successorTunnelPublicKey } =
      staged;
    async function authorizedChart(operationId: string) {
      if (
        signal.aborted ||
        !isPrimary() ||
        venueId !== (await cloud.plannedHandoverVenue()) ||
        successorTunnelPublicKey !== (await readTunnelPublicKey(tunnelDir))
      )
        return;
      const op = await readHandoverOperation(node, nodeId, operationId);
      if (
        op?.scenario !== "emergency" ||
        op.role !== "destination" ||
        op.sourceNodeId !== sourceNodeId ||
        op.destinationNodeId !== nodeId ||
        !ACTIVATED_OR_LATER.includes(op.state)
      )
        return;
      const activated = await readHandoverActivation(db, operationId);
      if (
        activated?.scenario !== "emergency" ||
        activated.sourceNodeId !== sourceNodeId ||
        activated.destinationNodeId !== nodeId
      )
        return;
      const chart = await readNodeMembership(db);
      if (
        chart?.signerNodeId === nodeId &&
        standingOf(chart, nodeId) === "serving-primary" &&
        isFencedStanding(standingOf(chart, sourceNodeId)) &&
        chart.body.nodes.filter(({ standing }) => standing === "serving-primary").length === 1 &&
        isPrimary() &&
        !signal.aborted
      )
        return chart;
    }
    const operationId =
      staged.operationId ?? (await readOpenHandoverOperation(node, nodeId))?.operationId;
    if (!operationId) return;
    const held = await authorizedChart(operationId);
    if (!held) return;
    const save = () => writeFileDurable(path, JSON.stringify(staged), 0o600);
    const report = (reason: string) => {
      if (!signal.aborted) log("warn", "cloud.emergency_handover_failed", { operationId, reason });
    };
    const stop = async (reason: string) => {
      staged.refused = true;
      await save();
      report(reason);
    };
    if (staged.chart === undefined) {
      const bytes = Buffer.from(JSON.stringify(held));
      if (bytes.length > EMERGENCY_CHART_MAX_BYTES) return stop("chart_too_large");
      staged.chart = bytes.toString("base64url");
      staged.operationId = operationId;
      await save();
      if (!(await authorizedChart(operationId))) return;
    }
    try {
      const response = await postCloudInstallation(
        {
          origin,
          privateKey: staged.cloudPrivateKey,
          view: { registration: { installationId: sourceInstallationId } },
        },
        "emergency-handover",
        {
          action: "emergency-handover",
          operationId,
          lease: "",
          body: encodeEmergencyHandover({
            origin,
            venueId,
            sourceInstallationId,
            operationId,
            chart: staged.chart,
          }),
        },
        signal,
      );
      if (!response.ok) {
        await response.body?.cancel();
        if (isCloudHandoverRefusal(response.status)) return stop("cloud_refused");
        const retryMs = response.status === 429 ? cloudHandoverRetryMs(response) : undefined;
        if (retryMs !== undefined) {
          staged.retryAt = Date.now() + retryMs;
          await save();
        } else report("submit_unconfirmed");
        return;
      }
      const installationId = successorInstallationId(
        await readInstallationReply(response),
        sourceInstallationId,
        venueId,
        successorTunnelPublicKey,
      );
      if (!installationId) return stop("placement_mismatch");
      if (
        await cloud.adoptPlannedHandover(
          {
            venueId,
            installationId,
            operationId,
            privateKey: staged.cloudPrivateKey,
            publicKey: staged.successorCloudPublicKey,
            tunnelPublicKey: successorTunnelPublicKey,
            remoteAccess: staged.remoteAccess,
          },
          async () => !!(await authorizedChart(operationId)),
          signal,
        )
      )
        await unlink(path).catch(() => report("staged_key_cleanup_failed"));
      else report("adoption_refused");
    } catch {
      report("submit_or_renewal_unconfirmed");
    }
  };
}
