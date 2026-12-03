import { createPublicKey, verify, type KeyObject } from "node:crypto";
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
export function envelope(value: unknown): { bytes: Buffer; signature: Buffer; values: unknown[] } {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(",") !== "payload,signature"
  )
    return invalid();
  const e = value as SignedEnvelope,
    bytes = decode(e.payload, 12000),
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
    const { values: v } = envelope(value);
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
      v[7].length > 4096
    )
      return invalid();
    if (v[2] === "planned-handover") {
      if (v[6] !== "") return invalid();
      validatePlannedHandoverBody(v[7]);
    }
    return {
      origin: v[1],
      action: v[2] as MachineAction,
      installationId: v[3],
      operationId: v[4],
      issuedAt: v[5],
      lease: v[6],
      body: v[7],
    };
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
      e = envelope(value);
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
