import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { canonicalize, type CanonicalValue } from "../canonicalize.js";
import {
  EMERGENCY_CHART_MAX_BYTES,
  emergencyBodyMax,
  emergencyPayloadMax,
  encodeEmergencySpareRenewal,
  readEmergencyBody,
  type EmergencyHandoverClaims,
  type EmergencySpare,
} from "./emergency-handover.js";
import { isPairingUuid } from "./pairing-proof.js";

export type MachineAction =
  | "emergency-hosting-display"
  | "billing-display"
  | "renew"
  | "configuration"
  | "report"
  | "revoke"
  | "backup-reserve"
  | "backup-publish"
  | "backup-stream-configure"
  | "backup-stream-observe"
  | "staff-certificate-submit"
  | "staff-certificate-status"
  | "email-submit"
  | "email-status"
  | "email-cancel"
  | "owner-recovery-read"
  | "owner-recovery-approve"
  | "owner-recovery-refuse"
  | "translation-submit"
  | "translation-status"
  | "translation-collect"
  | "translation-release"
  | "translation-abandon"
  | "address-lookup"
  | "tunnel-provision"
  | "planned-handover"
  | "emergency-handover"
  | "error-report"
  | "release-held"
  | "staff-report"
  | "staff-description";
export interface SignedEnvelope {
  payload: string;
  signature: string;
}
export interface MachineClaims {
  origin: string;
  action: MachineAction;
  installationId: string;
  operationId: string;
  issuedAt: number;
  lease: string;
  body: string;
}
export interface PlannedHandoverConfirmation {
  origin: string;
  venueId: string;
  sourceInstallationId: string;
  operationId: string;
  successorNodeId: string;
  successorCloudPublicKey: string;
  successorTunnelPublicKey: string;
  challengeNonce: string;
}
const plannedHandoverTag = "waitron-cloud-planned-handover-v1";
export class InstallationError extends Error {
  readonly code: "invalid_proof" | "unavailable" | "revoked" | "conflict" | "permission_denied";
  constructor(code: InstallationError["code"]) {
    super(code);
    this.code = code;
  }
}
export function invalid(): never {
  throw new InstallationError("invalid_proof");
}
export function decode(value: unknown, max: number): Buffer {
  if (
    typeof value !== "string" ||
    !value.length ||
    value.length > max ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    return invalid();
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value) return invalid();
  return bytes;
}
export function publicKey(value: string): KeyObject {
  const bytes = decode(value, 128),
    key = createPublicKey({ key: bytes, type: "spki", format: "der" });
  if (
    key.asymmetricKeyType !== "ed25519" ||
    !key.export({ type: "spki", format: "der" }).equals(bytes)
  )
    return invalid();
  return key;
}
export function originValid(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 256) return false;
  try {
    const url = new URL(value);
    return url.origin === value && ["http:", "https:"].includes(url.protocol);
  } catch {
    return false;
  }
}
export function dateValid(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}
export function envelope(
  value: unknown,
  max = 12000,
): { bytes: Buffer; signature: Buffer; values: unknown[] } {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(",") !== "payload,signature"
  )
    return invalid();
  const e = value as SignedEnvelope,
    bytes = decode(e.payload, max),
    signature = decode(e.signature, 86);
  const values: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (
    signature.length !== 64 ||
    !Array.isArray(values) ||
    !Buffer.from(JSON.stringify(values)).equals(bytes)
  )
    return invalid();
  return { bytes, signature, values };
}
export function encodeMachine(
  c: Omit<MachineClaims, "action" | "installationId"> & {
    action: string;
    installationId: string | undefined;
  },
): Buffer {
  return Buffer.from(
    JSON.stringify([
      "waitron-cloud-machine-v1",
      c.origin,
      c.action,
      c.installationId,
      c.operationId,
      c.issuedAt,
      c.lease,
      c.body,
    ]),
  );
}

function validatePlannedHandoverBody(body: string): void {
  const parsed: unknown = JSON.parse(body);
  if (!Array.isArray(parsed) || parsed.length !== 2 || JSON.stringify(parsed) !== body)
    return invalid();
  const [tag, value]: unknown[] = parsed;
  if (tag === "planned-handover-challenge" && typeof value === "string") publicKey(value);
  else if (tag === "planned-handover-submit") envelope(value);
  else invalid();
}

/** Returns unverified claims. Call verifyMachine with the key required by the route before acting on them. */
export function readMachineClaims(value: unknown): MachineClaims {
  try {
    const { values: v } = envelope(value, emergencyPayloadMax);
    const emergency = v[2] === "emergency-handover";
    if (!emergency && (value as SignedEnvelope).payload.length > 12000) return invalid();
    if (
      v.length !== 8 ||
      v[0] !== "waitron-cloud-machine-v1" ||
      !originValid(v[1]) ||
      ![
        "emergency-hosting-display",
        "billing-display",
        "renew",
        "configuration",
        "report",
        "revoke",
        "backup-reserve",
        "backup-publish",
        "backup-stream-configure",
        "backup-stream-observe",
        "staff-certificate-submit",
        "staff-certificate-status",
        "email-submit",
        "email-status",
        "email-cancel",
        "owner-recovery-read",
        "owner-recovery-approve",
        "owner-recovery-refuse",
        "translation-submit",
        "translation-status",
        "translation-collect",
        "translation-release",
        "translation-abandon",
        "address-lookup",
        "tunnel-provision",
        "planned-handover",
        "emergency-handover",
        "error-report",
        "release-held",
        "staff-report",
        "staff-description",
      ].includes(v[2] as string) ||
      !isPairingUuid(v[3]) ||
      !isPairingUuid(v[4]) ||
      !dateValid(v[5]) ||
      typeof v[6] !== "string" ||
      v[6].length > 4096 ||
      typeof v[7] !== "string" ||
      v[7].length > (emergency ? emergencyBodyMax : 4096)
    )
      return invalid();
    if (v[2] === "planned-handover") {
      if (v[6] !== "") return invalid();
      validatePlannedHandoverBody(v[7]);
    }
    const machine: MachineClaims = {
      origin: v[1],
      action: v[2] as MachineAction,
      installationId: v[3],
      operationId: v[4],
      issuedAt: v[5],
      lease: v[6],
      body: v[7],
    };
    if (emergency) {
      const body = readEmergencyBody(machine);
      if (!body) return invalid();
      emergencyChartBytes(body.chart);
    }
    return machine;
  } catch {
    return invalid();
  }
}
export function verifyMachine(
  value: unknown,
  key: string,
  origin: string,
  action: MachineAction,
  now = Date.now(),
): MachineClaims {
  try {
    const c = readMachineClaims(value),
      e = envelope(value, action === "emergency-handover" ? emergencyPayloadMax : 12000);
    if (
      c.origin !== origin ||
      c.action !== action ||
      Math.abs(now - c.issuedAt) > 60000 ||
      !verify(null, e.bytes, publicKey(key), e.signature)
    )
      return invalid();
    return c;
  } catch {
    return invalid();
  }
}

export function encodePlannedHandoverConfirmation(c: PlannedHandoverConfirmation): Buffer {
  return Buffer.from(
    JSON.stringify([
      plannedHandoverTag,
      c.origin,
      c.venueId,
      c.sourceInstallationId,
      c.operationId,
      c.successorNodeId,
      c.successorCloudPublicKey,
      c.successorTunnelPublicKey,
      c.challengeNonce,
    ]),
  );
}

export function verifyPlannedHandoverConfirmation(
  value: unknown,
  sourcePublicKey: string,
  expectedOrigin: string,
): PlannedHandoverConfirmation {
  try {
    const { bytes, signature, values: v } = envelope(value);
    if (
      v.length !== 9 ||
      v[0] !== plannedHandoverTag ||
      !originValid(v[1]) ||
      v[1] !== expectedOrigin ||
      !isPairingUuid(v[2]) ||
      !isPairingUuid(v[3]) ||
      !isPairingUuid(v[4]) ||
      !isPairingUuid(v[5]) ||
      typeof v[6] !== "string" ||
      typeof v[7] !== "string" ||
      typeof v[8] !== "string" ||
      decode(v[8], 43).length !== 32 ||
      !verify(null, bytes, publicKey(sourcePublicKey), signature)
    )
      return invalid();
    publicKey(v[6]);
    const tunnelKey = Buffer.from(v[7], "base64");
    if (tunnelKey.length !== 32 || tunnelKey.toString("base64") !== v[7]) return invalid();
    return {
      origin: v[1],
      venueId: v[2],
      sourceInstallationId: v[3],
      operationId: v[4],
      successorNodeId: v[5],
      successorCloudPublicKey: v[6],
      successorTunnelPublicKey: v[7],
      challengeNonce: v[8],
    };
  } catch {
    return invalid();
  }
}

function paddedBase64(value: unknown, size: number): Buffer {
  if (typeof value !== "string" || value.length !== Math.ceil(size / 3) * 4) return invalid();
  const bytes = Buffer.from(value, "base64");
  if (bytes.length !== size || bytes.toString("base64") !== value) return invalid();
  return bytes;
}

function membershipKey(value: unknown): KeyObject {
  return publicKey(paddedBase64(value, 44).toString("base64url"));
}

/** Read the renewal only after authenticating the current installation's machine proof. */
export function readEmergencySpareRenewal(c: MachineClaims): EmergencySpare | undefined {
  try {
    if (c.action !== "renew" || c.lease !== "") return invalid();
    if (c.body === "{}") return;
    const { emergencySpare: spare } = JSON.parse(c.body) as { emergencySpare?: EmergencySpare };
    if (
      !spare ||
      !isPairingUuid(spare.sourceNodeId) ||
      !isPairingUuid(spare.nodeId) ||
      spare.sourceNodeId === spare.nodeId ||
      encodeEmergencySpareRenewal(spare) !== c.body
    )
      return invalid();
    membershipKey(spare.localPublicKey);
    publicKey(spare.cloudPublicKey);
    paddedBase64(spare.tunnelPublicKey, 32);
    return spare;
  } catch {
    return invalid();
  }
}

function emergencyChartBytes(chart: string): Buffer {
  const bytes = decode(chart, emergencyBodyMax);
  if (bytes.length > EMERGENCY_CHART_MAX_BYTES) return invalid();
  return bytes;
}

export function verifyEmergencyHandover(
  value: unknown,
  expected: {
    origin: string;
    venueId: string;
    sourceInstallationId: string;
    spare: EmergencySpare;
  },
  now: number,
): EmergencyHandoverClaims {
  try {
    const { origin, sourceInstallationId, spare, venueId } = expected;
    const machine = verifyMachine(value, spare.cloudPublicKey, origin, "emergency-handover", now);
    const request = readEmergencyBody(machine);
    if (request?.venueId !== venueId || machine.installationId !== sourceInstallationId)
      return invalid();
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      emergencyChartBytes(request.chart),
    );
    const chart = JSON.parse(text);
    const { body, signerNodeId, signature, endorsements } = chart;
    if (
      Object.keys(chart).length !== 4 ||
      signerNodeId !== spare.nodeId ||
      Object.keys(body).length !== ("revoked" in body ? 3 : 2) ||
      !Array.isArray(endorsements) ||
      endorsements.length > 8 ||
      !endorsements.every((entry: unknown) =>
        stringFields(entry, ["nodeId", "publicKey", "endorsedBy", "signature"]),
      ) ||
      !Number.isInteger(body.term) ||
      body.term < 0 ||
      !Array.isArray(body.nodes) ||
      body.nodes.length > 8
    )
      return invalid();
    const revoked: unknown[] = "revoked" in body ? body.revoked : [];
    if (
      !Array.isArray(revoked) ||
      revoked.length > 256 ||
      !revoked.every((id) => typeof id === "string") ||
      ("revoked" in body && revoked.length === 0) ||
      new Set(revoked).size !== revoked.length
    )
      return invalid();
    const statuses = new Map<string, string>();
    for (const entry of body.nodes as unknown[]) {
      if (!stringFields(entry, ["nodeId", "contactUrl", "standing"])) return invalid();
      const { nodeId, standing } = entry;
      if (
        !["serving-primary", "serving-secondary", "sell-only", "evicted"].includes(standing) ||
        statuses.has(nodeId) ||
        revoked.includes(nodeId)
      )
        return invalid();
      statuses.set(nodeId, standing);
    }
    const sourceStanding = statuses.get(spare.sourceNodeId);
    if (
      statuses.get(spare.nodeId) !== "serving-primary" ||
      [...statuses.values()].filter((standing) => standing === "serving-primary").length !== 1 ||
      !(
        sourceStanding === "sell-only" ||
        sourceStanding === "evicted" ||
        revoked.includes(spare.sourceNodeId)
      ) ||
      !verify(
        null,
        Buffer.from(canonicalize(body as CanonicalValue)),
        membershipKey(spare.localPublicKey),
        paddedBase64(signature, 64),
      )
    )
      return invalid();
    return request;
  } catch {
    return invalid();
  }
}

function stringFields<K extends string>(
  value: unknown,
  fields: readonly K[],
): value is Record<K, string> {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === fields.length &&
    fields.every((key) => typeof (value as Record<K, unknown>)[key] === "string")
  );
}
