import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import {
  isPairingV4Profile,
  type PairingDemoClaims,
  type PairingV4Operation,
} from "@waitron/contract";
import { AppError } from "@waitron/shared";
import type { VenueRequest } from "@waitron/provisioning";
import type { CloudRegistration } from "./cloud-client-types.js";
import "./errors.js";

export const CLOUD_SIGN_IN_CALLBACK = "/cloud/pairing/callback";

export type CloudSignInProfile = Extract<PairingV4Operation, { action: "complete" }>["args"];
type DemoProfile = Extract<PairingDemoClaims, { action: "complete" }>["args"];
export type CloudSignInOperation =
  | Exclude<PairingV4Operation, { action: "complete" }>
  | { action: "complete"; args: CloudSignInProfile | DemoProfile };
export interface CloudSignInBinding {
  tab: string;
  session: string;
  kind?: "setup";
  setupIntent?: "demo";
}
export type CloudSignInReturn = { requestId: string; state: string } & (
  { code: string } | { error: "access_denied" | "expired" }
);
type Attempt = CloudSignInBinding & {
  requestId: string;
  state: string;
  verifier: string;
  expiresAt: string;
  phase: "awaiting_cloud" | "redeeming" | "account_bound";
  profile?: CloudSignInProfile | DemoProfile;
  resumeSetup?: true;
  publishedNodeId?: string;
  emailRelayEnabled?: true;
  provisionalRegistration?: CloudRegistration;
  /** The Cloud account that signed in, when Cloud names it. */
  accountEmail?: string;
};
export type PreparedSetupAdmin = Omit<VenueRequest["admin"], "locale">;
type HeldSetupAdmin = CloudSignInBinding & { expiresAt: number; admin: PreparedSetupAdmin };

export interface CloudSignInState {
  version: 4;
  origin: string;
  privateKey: string;
  publicKey: string;
  /** Made in Setup and not yet saved with a venue; an installed box ignores the file. */
  setupOnly?: true;
  /** Remote access was off before Connect again. */
  remoteAccessEnabled?: false;
  attempt?: Attempt;
  setupAdmin?: HeldSetupAdmin;
}

export function newCloudSignInState(origin: string): CloudSignInState {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    version: 4,
    origin,
    privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
    publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
  };
}

export const cloudSignInId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const token = (value: unknown): value is string =>
  typeof value === "string" && /^[\w-]{42}[AEIMQUYcgkosw048]$/.test(value);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const instant = (value: unknown): value is string =>
  typeof value === "string" && Number.isFinite(Date.parse(value));
const accountAddress = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 254 && /^[^\s@\p{C}]+@[^\s@\p{C}]+$/u.test(value);

function validSetupIntent(value: Record<string, unknown>): boolean {
  return (
    value.setupIntent === undefined || (value.kind === "setup" && value.setupIntent === "demo")
  );
}

function validProfile(value: unknown, demo: boolean): boolean {
  if (!demo) return isPairingV4Profile(value);
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [country, name, address, legalName] = value;
  return isPairingV4Profile([country, name, address, "", legalName]);
}

export function readHeldSetupAdmin(value: unknown): HeldSetupAdmin | undefined {
  if (value === undefined) return;
  const hash = (input: unknown) =>
    typeof input === "string" && /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(input);
  if (
    !record(value) ||
    value.kind !== "setup" ||
    !validSetupIntent(value) ||
    !cloudSignInId(value.tab) ||
    typeof value.session !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.session) ||
    !Number.isSafeInteger(value.expiresAt) ||
    !record(value.admin) ||
    typeof value.admin.displayName !== "string" ||
    typeof value.admin.email !== "string" ||
    (value.admin.firstNames !== null && typeof value.admin.firstNames !== "string") ||
    (value.admin.lastNames !== null && typeof value.admin.lastNames !== "string") ||
    !hash(value.admin.passwordHash) ||
    !hash(value.admin.pinHash)
  )
    throw new AppError("cloud.state_invalid", {});
  return value as unknown as HeldSetupAdmin;
}

export function readCloudSignInReturn(value: Record<string, unknown>): CloudSignInReturn {
  const { requestId, state, code, error } = value;
  if (Object.keys(value).length === 4 && cloudSignInId(requestId) && token(state)) {
    if (token(code) && !Object.hasOwn(value, "error")) return { requestId, state, code };
    if ((error === "access_denied" || error === "expired") && !Object.hasOwn(value, "code"))
      return { requestId, state, error };
  }
  throw new AppError("cloud.request_invalid", {});
}

function readRegistration(value: unknown): CloudRegistration | undefined {
  if (
    !record(value) ||
    !cloudSignInId(value.venueId) ||
    !cloudSignInId(value.installationId) ||
    !cloudSignInId(value.organisationId) ||
    !cloudSignInId(value.legalBusinessId)
  )
    return;
  const { venueId, installationId, organisationId, legalBusinessId } = value;
  return { venueId, installationId, organisationId, legalBusinessId };
}

export function readCloudSignInAttempt(value: unknown): Attempt | undefined {
  if (value === undefined) return;
  if (
    !record(value) ||
    !cloudSignInId(value.requestId) ||
    !cloudSignInId(value.tab) ||
    typeof value.session !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.session) ||
    !token(value.state) ||
    !token(value.verifier) ||
    !instant(value.expiresAt) ||
    !["awaiting_cloud", "redeeming", "account_bound"].includes(value.phase as string) ||
    !validSetupIntent(value) ||
    (value.profile !== undefined && !validProfile(value.profile, value.setupIntent === "demo")) ||
    (value.kind !== undefined && value.kind !== "setup") ||
    (value.publishedNodeId !== undefined &&
      (value.kind !== "setup" ||
        value.phase !== "account_bound" ||
        !cloudSignInId(value.publishedNodeId))) ||
    (value.emailRelayEnabled !== undefined &&
      (value.emailRelayEnabled !== true ||
        value.provisionalRegistration === undefined ||
        (value.publishedNodeId === undefined && value.resumeSetup !== true))) ||
    (value.resumeSetup !== undefined && (value.resumeSetup !== true || value.kind !== undefined)) ||
    (value.provisionalRegistration !== undefined &&
      value.kind !== "setup" &&
      value.resumeSetup !== true)
  )
    throw new AppError("cloud.state_invalid", {});
  const attempt = value as unknown as Attempt;
  if (attempt.provisionalRegistration !== undefined) {
    const registration = readRegistration(attempt.provisionalRegistration);
    if (!registration) throw new AppError("cloud.state_invalid", {});
    attempt.provisionalRegistration = registration;
  }
  return attempt;
}

export function newCloudSignInAttempt(
  binding: CloudSignInBinding &
    Pick<Attempt, "resumeSetup" | "provisionalRegistration" | "emailRelayEnabled">,
): Attempt {
  return {
    ...binding,
    requestId: randomUUID(),
    state: randomBytes(32).toString("base64url"),
    verifier: randomBytes(32).toString("base64url"),
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    phase: "awaiting_cloud",
  };
}

type Reply =
  | { state: "awaiting_cloud"; expiresAt: string }
  | {
      state: "account_bound";
      expiresAt: string;
      provisionalRegistration?: CloudRegistration;
      accountEmail?: string;
    }
  | { state: "complete"; expiresAt: string; registration: CloudRegistration };

export function readCloudSignInReply(
  result: unknown,
  origin: string,
  attempt: Attempt,
  { action, args }: CloudSignInOperation,
): Reply & { authorizationUrl?: string } {
  const { requestId } = attempt;
  if (!record(result) || result.requestId !== requestId || !instant(result.expiresAt))
    throw new Error();
  const { expiresAt, registration } = result;
  if (action === "start") {
    if (result.state !== "awaiting_cloud" || typeof result.authorizationUrl !== "string")
      throw new Error();
    const url = new URL(result.authorizationUrl);
    const query = url.searchParams;
    if (
      url.origin !== origin ||
      url.pathname !== "/login" ||
      url.username ||
      url.password ||
      url.hash ||
      query.size !== 4 ||
      query.get("request_id") !== requestId ||
      query.get("state") !== attempt.state ||
      query.get("code_challenge") !== args[2] ||
      query.get("code_challenge_method") !== "S256"
    )
      throw new Error();
    return { state: "awaiting_cloud", expiresAt, authorizationUrl: url.href };
  }
  if ((action === "redeem" || action === "status") && result.state === "account_bound") {
    if (Object.hasOwn(result, "registration")) throw new Error();
    const { provisionalRegistration, accountEmail } = result;
    // An older Cloud names no account, and the sign-in stands without a name.
    const named = accountAddress(accountEmail) ? { accountEmail } : {};
    if (provisionalRegistration !== undefined) {
      const provisional = readRegistration(provisionalRegistration);
      if ((!attempt.resumeSetup && attempt.kind !== "setup") || !provisional) throw new Error();
      return { state: "account_bound", expiresAt, provisionalRegistration: provisional, ...named };
    }
    return { state: "account_bound", expiresAt, ...named };
  }
  if (
    action === "status" &&
    result.state === "awaiting_cloud" &&
    !Object.hasOwn(result, "registration") &&
    !Object.hasOwn(result, "provisionalRegistration")
  )
    return { state: "awaiting_cloud", expiresAt };
  if ((action === "complete" || action === "status") && result.state === "complete") {
    const final = readRegistration(registration);
    if (!final) throw new Error();
    const provisional = attempt.provisionalRegistration;
    if (provisional) {
      const businessChanged = final.legalBusinessId !== provisional.legalBusinessId;
      const groupChanged = final.organisationId !== provisional.organisationId;
      if (
        final.installationId !== provisional.installationId ||
        final.venueId !== provisional.venueId ||
        businessChanged !== groupChanged ||
        (businessChanged && attempt.setupIntent === "demo")
      )
        throw new Error();
    }
    return { state: "complete", expiresAt, registration: final };
  }
  throw new Error();
}

export const cloudSignInChallenge = (verifier: string) =>
  createHash("sha256").update(verifier, "ascii").digest("base64url");
