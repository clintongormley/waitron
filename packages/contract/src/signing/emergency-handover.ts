import { isPairingUuid } from "./pairing-proof.js";
import type { MachineClaims } from "./installation-proof.js";

const tag = "waitron-cloud-emergency-handover-v1";
export const EMERGENCY_CHART_MAX_BYTES = 32768;
export const EMERGENCY_HANDOVER_REQUEST_MAX_BYTES = 65536;
export const emergencyBodyMax = 45000;
export const emergencyPayloadMax = 61000;

export interface EmergencySpare {
  sourceNodeId: string;
  nodeId: string;
  localPublicKey: string;
  cloudPublicKey: string;
  tunnelPublicKey: string;
}

export interface EmergencyHandoverClaims {
  origin: string;
  venueId: string;
  sourceInstallationId: string;
  operationId: string;
  chart: string;
}

export function encodeEmergencySpareRenewal(spare?: EmergencySpare): string {
  if (spare === undefined) return "{}";
  const { sourceNodeId, nodeId, localPublicKey, cloudPublicKey, tunnelPublicKey } = spare;
  return JSON.stringify({
    emergencySpare: { sourceNodeId, nodeId, localPublicKey, cloudPublicKey, tunnelPublicKey },
  });
}

export function encodeEmergencyHandover(c: EmergencyHandoverClaims): string {
  return JSON.stringify([tag, c.origin, c.venueId, c.sourceInstallationId, c.operationId, c.chart]);
}

export function readEmergencyBody(c: MachineClaims): EmergencyHandoverClaims | undefined {
  const values: unknown = JSON.parse(c.body);
  if (!Array.isArray(values) || c.lease !== "") return;
  const venueId: unknown = values[2],
    chart: unknown = values[5];
  if (!isPairingUuid(venueId) || typeof chart !== "string") return;
  const claims = {
    origin: c.origin,
    venueId,
    sourceInstallationId: c.installationId,
    operationId: c.operationId,
    chart,
  };
  if (encodeEmergencyHandover(claims) === c.body) return claims;
}
