import { createPrivateKey, createPublicKey } from "node:crypto";
import { lstat, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { EmergencySpare } from "@waitron/contract";
import { readNodeMembership } from "@waitron/db";
import { isOperationId } from "@waitron/handover";
import { servingPrimaryNodeId, standingOf } from "@waitron/membership";
import { readPairLink, readPinnedPrimaryKey } from "@waitron/node-db";
import { writeFileDurable } from "@waitron/provisioning";
import { AppError } from "@waitron/shared";
import { CLOUD_EMERGENCY_SPARE_FILE } from "@waitron/store";
import { createTurns } from "./backup-turns.js";
import type { CloudConnection } from "./cloud-client.js";
import {
  newCloudHandoverKeys,
  readCloudHandoverKeys,
  type CloudHandoverKeys,
} from "./cloud-handover-keys.js";
import { readTunnelPublicKey } from "./cloud-tunnel.js";
import type { PeerStatusApiDeps } from "./peer-status-api.js";
import "./errors.js";

interface EmergencySpareSource {
  origin: string;
  venueId: string;
  sourceInstallationId: string;
  /** Present only when the main box has access from outside off. */
  remoteAccess?: false;
}
export interface EmergencySpareBinding extends EmergencySpareSource {
  sourceNodeId: string;
  nodeId: string;
}
export type EmergencySpareReply = EmergencySpareBinding & CloudHandoverKeys;
interface StagedEmergencySpare extends EmergencySpareReply {
  cloudPrivateKey: string;
  operationId?: string;
  chart?: string;
  retryAt?: number;
  refused?: true;
}

export function readEmergencySpareBinding(value: unknown): EmergencySpareBinding | undefined {
  if (!value || typeof value !== "object") return;
  const { origin, venueId, sourceInstallationId, sourceNodeId, nodeId, remoteAccess } =
    value as Partial<EmergencySpareBinding>;
  if (
    typeof origin === "string" &&
    origin.length <= 2048 &&
    isOperationId(venueId) &&
    isOperationId(sourceInstallationId) &&
    isOperationId(sourceNodeId) &&
    isOperationId(nodeId) &&
    sourceNodeId !== nodeId &&
    (remoteAccess === undefined || remoteAccess === false)
  )
    return {
      origin,
      venueId,
      sourceInstallationId,
      sourceNodeId,
      nodeId,
      ...(remoteAccess === false && { remoteAccess }),
    };
}

export function sameEmergencySpareSource(a: EmergencySpareSource, b: EmergencySpareSource) {
  return (
    a.origin === b.origin &&
    a.venueId === b.venueId &&
    a.sourceInstallationId === b.sourceInstallationId
  );
}

function sameBinding(binding: EmergencySpareBinding, value: unknown) {
  const other = readEmergencySpareBinding(value);
  return (
    other !== undefined &&
    other.sourceNodeId === binding.sourceNodeId &&
    other.nodeId === binding.nodeId &&
    sameEmergencySpareSource(binding, other)
  );
}

export async function readStagedEmergencySpare(
  path: string,
): Promise<StagedEmergencySpare | undefined> {
  let text: string;
  try {
    const info = await lstat(path);
    if (!info.isFile() || (info.mode & 0o077) !== 0 || info.size > 65536)
      throw new AppError("cloud.state_invalid", {});
    text = await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  try {
    const staged = JSON.parse(text) as StagedEmergencySpare;
    if (!readEmergencySpareBinding(staged) || !readCloudHandoverKeys(staged)) throw new Error();
    const key = createPrivateKey({
      key: Buffer.from(staged.cloudPrivateKey, "base64url"),
      format: "der",
      type: "pkcs8",
    });
    if (
      createPublicKey(key).export({ format: "der", type: "spki" }).toString("base64url") !==
      staged.successorCloudPublicKey
    )
      throw new Error();
    return staged;
  } catch {
    throw new AppError("cloud.state_invalid", {});
  }
}

export function emergencySpareFromReply(
  binding: EmergencySpareBinding,
  value: unknown,
  localPublicKey: string,
): EmergencySpare | undefined {
  const keys = sameBinding(binding, value) && readCloudHandoverKeys(value);
  if (!keys) return;
  return {
    sourceNodeId: binding.sourceNodeId,
    nodeId: binding.nodeId,
    localPublicKey,
    cloudPublicKey: keys.successorCloudPublicKey,
    tunnelPublicKey: keys.successorTunnelPublicKey,
  };
}

export function emergencySpareReader(
  { db, node, nodeId }: PeerStatusApiDeps,
  config: { stateDir: string; tunnelControlDir?: string },
  cloud: Pick<CloudConnection, "plannedHandoverVenue" | "plannedHandoverOrigin"> | undefined,
  isMirror: () => boolean,
  follower: { readCloudVenueId(): Promise<string | null | undefined> } | undefined,
): PeerStatusApiDeps["readEmergencySpare"] {
  const { tunnelControlDir } = config;
  if (!cloud || !tunnelControlDir) return;
  const path = join(config.stateDir, CLOUD_EMERGENCY_SPARE_FILE);
  const turn = createTurns();
  const readVenueId = async () => {
    const venueId = await follower?.readCloudVenueId();
    if (venueId === undefined) throw new AppError("cloud.emergency_spare_copy_unavailable", {});
    return venueId;
  };
  return (binding, signerNodeId) =>
    turn(async () => {
      const { sourceNodeId, venueId, origin } = binding;
      if (
        !isMirror() ||
        binding.nodeId !== nodeId ||
        sourceNodeId !== signerNodeId ||
        origin !== cloud.plannedHandoverOrigin
      )
        return;
      const chart = await readNodeMembership(db);
      const link = await readPairLink(node, nodeId);
      const pin = await readPinnedPrimaryKey(node, nodeId);
      if (
        link?.role !== "serves" ||
        link.state !== "copied" ||
        link.peerNodeId !== sourceNodeId ||
        pin?.primaryNodeId !== sourceNodeId ||
        pin.publicKey !== link.peerPublicKey ||
        !chart ||
        servingPrimaryNodeId(chart) !== sourceNodeId ||
        standingOf(chart, nodeId) !== "serving-secondary"
      )
        return;
      if (venueId !== (await cloud.plannedHandoverVenue(readVenueId))) return;
      const successorTunnelPublicKey = await readTunnelPublicKey(tunnelControlDir);
      if (!successorTunnelPublicKey) return;
      const saved = await readStagedEmergencySpare(path).catch((error: unknown): undefined => {
        if (!(error instanceof AppError)) throw error;
      });
      if (venueId !== (await cloud.plannedHandoverVenue(readVenueId)) || !isMirror()) return;
      const kept =
        saved?.successorTunnelPublicKey === successorTunnelPublicKey && sameBinding(binding, saved)
          ? saved
          : undefined;
      const { cloudPrivateKey, successorCloudPublicKey } = kept ?? newCloudHandoverKeys();
      const reply = { ...binding, successorCloudPublicKey, successorTunnelPublicKey };
      if (
        kept &&
        kept.remoteAccess === binding.remoteAccess &&
        !kept.operationId &&
        !kept.chart &&
        !kept.retryAt &&
        !kept.refused
      )
        return reply;
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFileDurable(path, JSON.stringify({ ...reply, cloudPrivateKey }), 0o600);
      return isMirror() ? reply : undefined;
    });
}
