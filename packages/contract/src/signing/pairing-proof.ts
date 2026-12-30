import { createPublicKey, verify } from "node:crypto";
export type PairingAction = "start" | "status" | "complete";
export interface PairingClaims {
  origin: string;
  action: PairingAction;
  requestId: string;
  publicKey: string;
  venueId: string;
  environment: "test" | "production";
  code: string;
  organisationId: string;
  legalBusinessId: string;
  issuedAt: number;
  venueName: string;
}
export const PAIRING_VENUE_NAME_MAX = 120;
export const pairingVenueName = (raw: string): string =>
  [...raw.trim()].slice(0, PAIRING_VENUE_NAME_MAX).join("").trim();
export class PairingError extends Error {
  readonly code:
    | "invalid_proof"
    | "pairing_unavailable"
    | "binding_conflict"
    | "approval_required"
    | "permission_denied";
  constructor(code: PairingError["code"]) {
    super(code);
    this.code = code;
  }
}
export const isPairingUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export function pairingPayload(c: PairingClaims): Buffer {
  return Buffer.from(
    JSON.stringify([
      "waitron-cloud-pair-v3",
      c.origin,
      c.action,
      c.requestId,
      c.publicKey,
      c.venueId,
      c.environment,
      c.code,
      c.organisationId,
      c.legalBusinessId,
      c.issuedAt,
      c.venueName,
    ]),
  );
}
function decode(value: string, max: number): Buffer {
  if (
    typeof value !== "string" ||
    value.length > max ||
    !value.length ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    throw new PairingError("invalid_proof");
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value) throw new PairingError("invalid_proof");
  return bytes;
}
function verifySignature(bytes: Buffer, publicKey: string, signature: string): boolean {
  const keyBytes = decode(publicKey, 128);
  const key = createPublicKey({ key: keyBytes, type: "spki", format: "der" });
  return (
    key.asymmetricKeyType === "ed25519" &&
    key.export({ type: "spki", format: "der" }).equals(keyBytes) &&
    verify(null, bytes, key, decode(signature, 86))
  );
}
export function verifyPairingProof(
  payload: string,
  signature: string,
  origin: string,
  action: string,
  now = Date.now(),
): PairingClaims {
  try {
    const bytes = decode(payload, 4096);
    const values: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (
      !Array.isArray(values) ||
      values.length !== 12 ||
      values[0] !== "waitron-cloud-pair-v3" ||
      values.slice(0, 10).some((v) => typeof v !== "string") ||
      typeof values[11] !== "string"
    )
      throw new Error();
    const [
      ,
      audience,
      operation,
      requestId,
      publicKey,
      venueId,
      environment,
      code,
      organisationId,
      legalBusinessId,
      issuedAt,
      venueName,
    ] = values;
    if (
      audience !== origin ||
      operation !== action ||
      !["start", "status", "complete"].includes(operation) ||
      !isPairingUuid(requestId) ||
      (venueId !== "" && !isPairingUuid(venueId)) ||
      !["test", "production"].includes(environment) ||
      !Number.isSafeInteger(issuedAt) ||
      Math.abs(now - issuedAt) > 60000 ||
      venueName !== pairingVenueName(venueName) ||
      (operation !== "start" && venueName !== "")
    )
      throw new Error();
    if (
      operation === "start"
        ? !/^\d{8}$/.test(code) || organisationId !== "" || legalBusinessId !== ""
        : operation === "status"
          ? code !== "" || organisationId !== "" || legalBusinessId !== ""
          : code !== "" || !isPairingUuid(organisationId) || !isPairingUuid(legalBusinessId)
    )
      throw new Error();
    const c: PairingClaims = {
      origin: audience,
      action: operation,
      requestId,
      publicKey,
      venueId,
      environment,
      code,
      organisationId,
      legalBusinessId,
      issuedAt,
      venueName,
    };
    if (!pairingPayload(c).equals(bytes) || !verifySignature(bytes, publicKey, signature))
      throw new Error();
    return c;
  } catch {
    throw new PairingError("invalid_proof");
  }
}

type PairingV4Arguments = {
  start: readonly [redirectUri: string, state: string, codeChallenge: string];
  redeem: readonly [code: string, codeVerifier: string];
  status: readonly [];
  complete: readonly [
    countryCode: string,
    venueName: string,
    address: readonly [
      addressLine1: string,
      addressLine2: string,
      postalCode: string,
      city: string,
      province: string,
    ],
    taxNumber: string,
    legalName: string,
  ];
};
export type PairingV4Action = keyof PairingV4Arguments;
export type PairingV4Operation = {
  [Action in PairingV4Action]: { action: Action; args: PairingV4Arguments[Action] };
}[PairingV4Action];
type PairingProofClaims = {
  origin: string;
  requestId: string;
  publicKey: string;
  issuedAt: number;
};
export type PairingV4Claims = PairingProofClaims & PairingV4Operation;

type PairingDemoOperation =
  | Exclude<PairingV4Operation, { action: "complete" }>
  | {
      action: "complete";
      args: readonly [
        countryCode: string,
        venueName: string,
        address: PairingV4Arguments["complete"][2],
        legalName: string,
      ];
    };
export type PairingDemoClaims = PairingProofClaims & PairingDemoOperation;

const DEMO_PAIRING_VERSION = "waitron-cloud-pair-demo-v1";
type PairingProofVersion =
  "waitron-cloud-pair-v4" | "waitron-cloud-pair-v5" | typeof DEMO_PAIRING_VERSION;

export function pairingV4Payload(c: PairingV4Claims): Buffer {
  return pairingVersionPayload(c, "waitron-cloud-pair-v4");
}

export function pairingV5Payload(c: PairingV4Claims): Buffer {
  return pairingVersionPayload(c, "waitron-cloud-pair-v5");
}

export function pairingDemoPayload(c: PairingDemoClaims): Buffer {
  return pairingVersionPayload(c, DEMO_PAIRING_VERSION);
}

function pairingVersionPayload(
  c: PairingV4Claims | PairingDemoClaims,
  version: PairingProofVersion,
): Buffer {
  return Buffer.from(
    JSON.stringify([
      version,
      c.origin,
      c.action,
      c.requestId,
      c.publicKey,
      "test",
      c.issuedAt,
      c.args,
    ]),
  );
}

function singleLine(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
  );
}

function codePointsWithin(value: unknown, maximum: number): boolean {
  return singleLine(value) && [...value].length <= maximum;
}

function isPairingToken(value: unknown): boolean {
  return typeof value === "string" && decode(value, 43).length === 32;
}

type PairingRequest = {
  action: string;
  args: unknown;
};

function validV4Operation(request: PairingRequest): request is PairingV4Operation {
  const { action, args } = request;
  if (!Array.isArray(args)) return false;
  switch (action) {
    case "start":
      return (
        args.length === 3 &&
        singleLine(args[0]) &&
        args[0].length > 0 &&
        isPairingToken(args[1]) &&
        isPairingToken(args[2])
      );
    case "redeem":
      return args.length === 2 && isPairingToken(args[0]) && isPairingToken(args[1]);
    case "status":
      return args.length === 0;
    case "complete": {
      const [countryCode, venueName, address, taxNumber, legalName] = args;
      return (
        args.length === 5 &&
        validPairingProfileFields(countryCode, venueName, address, legalName) &&
        singleLine(taxNumber) &&
        taxNumber.length <= 32
      );
    }
    default:
      return false;
  }
}

function validPairingProfileFields(
  countryCode: unknown,
  venueName: unknown,
  address: unknown,
  legalName: unknown,
): boolean {
  const addressLimits = [200, 200, 20, 200, 100];
  return (
    typeof countryCode === "string" &&
    /^[A-Z]{2}$/.test(countryCode) &&
    venueName !== "" &&
    codePointsWithin(venueName, PAIRING_VENUE_NAME_MAX) &&
    Array.isArray(address) &&
    address.length === addressLimits.length &&
    addressLimits.every((limit, index) => codePointsWithin(address[index], limit)) &&
    singleLine(legalName) &&
    legalName.length > 0 &&
    legalName.length <= 200
  );
}

function validDemoOperation(request: PairingRequest): request is PairingDemoOperation {
  const { action, args } = request;
  if (action !== "complete") return validV4Operation(request);
  if (!Array.isArray(args) || args.length !== 4) return false;
  const [countryCode, venueName, address, legalName] = args;
  return validPairingProfileFields(countryCode, venueName, address, legalName);
}

export function isPairingV4Profile(args: unknown): args is PairingV4Arguments["complete"] {
  return validV4Operation({ action: "complete", args });
}

export function verifyPairingV4Proof(
  payload: string,
  signature: string,
  origin: string,
  action: string,
  now = Date.now(),
): PairingV4Claims {
  return verifyPairingVersionProof(
    payload,
    signature,
    origin,
    action,
    now,
    "waitron-cloud-pair-v4",
    validV4Operation,
  );
}

export function verifyPairingV5Proof(
  payload: string,
  signature: string,
  origin: string,
  action: string,
  now = Date.now(),
): PairingV4Claims {
  return verifyPairingVersionProof(
    payload,
    signature,
    origin,
    action,
    now,
    "waitron-cloud-pair-v5",
    validV4Operation,
  );
}

export function verifyPairingDemoProof(
  payload: string,
  signature: string,
  origin: string,
  action: string,
  now = Date.now(),
): PairingDemoClaims {
  return verifyPairingVersionProof(
    payload,
    signature,
    origin,
    action,
    now,
    DEMO_PAIRING_VERSION,
    validDemoOperation,
  );
}

function verifyPairingVersionProof<Operation extends PairingV4Operation | PairingDemoOperation>(
  payload: string,
  signature: string,
  origin: string,
  action: string,
  now: number,
  expectedVersion: PairingProofVersion,
  validOperation: (request: PairingRequest) => request is Operation,
): PairingProofClaims & Operation {
  try {
    const bytes = decode(payload, 8192);
    const values: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(values) || values.length !== 8) throw new Error();
    const [version, audience, operation, requestId, publicKey, environment, issuedAt, args] =
      values;
    const request = { action, args };
    if (
      version !== expectedVersion ||
      audience !== origin ||
      operation !== action ||
      !isPairingUuid(requestId) ||
      typeof publicKey !== "string" ||
      environment !== "test" ||
      !Number.isSafeInteger(issuedAt) ||
      Math.abs(now - issuedAt) > 60000 ||
      !validOperation(request)
    )
      throw new Error();
    const claims = { origin, requestId, publicKey, issuedAt, ...request };
    if (
      !pairingVersionPayload(claims, expectedVersion).equals(bytes) ||
      !verifySignature(bytes, publicKey, signature)
    )
      throw new Error();
    return claims;
  } catch {
    throw new PairingError("invalid_proof");
  }
}

export function pairingGoLivePayload(
  c: PairingClaims & { environment: "production" },
  target: { sourceInstallationId: string; nodeId: string; tunnelPublicKey: string },
  business?: { country: string; taxId: string; legalName: string },
): Buffer {
  const args =
    c.action === "start"
      ? business
        ? [
            c.code,
            c.venueName,
            c.organisationId,
            c.legalBusinessId,
            business.country,
            business.taxId,
            business.legalName,
          ]
        : [c.code, c.venueName]
      : c.action === "complete"
        ? [c.organisationId, c.legalBusinessId]
        : [];
  return Buffer.from(
    JSON.stringify([
      "waitron-cloud-pair-go-live-v1",
      c.origin,
      c.action,
      c.requestId,
      c.publicKey,
      c.environment,
      c.issuedAt,
      c.venueId,
      target.sourceInstallationId,
      target.nodeId,
      target.tunnelPublicKey,
      args,
    ]),
  );
}
