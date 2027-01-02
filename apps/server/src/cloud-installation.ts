import type { CloudSignInState } from "./cloud-sign-in.js";
import { readCloudResponseBytes, signCloudPayload } from "./cloud-signed-request.js";
import {
  encodeEmergencySpareRenewal,
  encodeMachine,
  readEmergencySpareRenewal,
} from "@waitron/contract";
import { randomUUID } from "node:crypto";
import { AppError } from "@waitron/shared";
import type {
  CloudConnectionOptions,
  SavedCloudState,
  CloudRegistration,
  CloudInstallationCredentials,
} from "./cloud-client-types.js";
import {
  freshHandoverTunnelKey,
  placedForAnotherKey,
  readTunnelPublicKey,
  remoteAccessEnabledFor,
  remoteAccessListed,
} from "./cloud-tunnel.js";
import "./errors.js";
type Action = "renew" | "configuration" | "report" | "revoke";
interface Envelope {
  payload: string;
  signature: string;
}
interface Pending {
  action: Action;
  operationId: string;
  lease: string;
  body: string;
}
const ORIGINAL_SERVICES = ["continuous_backup", "remote_access", "retained_snapshots"] as const;
const SERVICES = [...ORIGINAL_SERVICES, "content_translation"] as const;
type Service = (typeof SERVICES)[number];
/** Asks Cloud for the fourth service, `content_translation` (contract, "Translate all, version 1"). */
const configurationBody = (managementOrigin?: string) =>
  JSON.stringify({ servicesVersion: 2, ...(managementOrigin ? { managementOrigin } : {}) });
export interface CloudObservation {
  service: Service;
  health: "unknown" | "healthy" | "degraded" | "failed";
  failure: "unavailable" | "authentication" | "configuration" | "storage" | "capacity" | null;
}
interface ServiceView extends CloudObservation {
  state: "unconfigured" | "provisioning" | "ready" | "failed";
  configuration: Record<string, unknown>;
  observedAt: string | null;
}
interface View extends CloudRegistration {
  environment: "test" | "production";
  revision: number;
  revokedAt: string | null;
  lastContactAt: string | null;
  leaseExpiresAt: string | null;
  demoExpiresAt?: string;
  services: ServiceView[];
}
export interface CloudInstallationState {
  emergencyChartUnconfirmed?: true;
  tunnelConflict?: true;
  tunnelPlanRequired?: true;
  view?: View;
  lease?: Envelope;
  pending?: Pending;
  unavailable: boolean;
  revoked: boolean;
  /** Cloud's answer to a real box that another box has connected in its place. */
  replaced?: true;
  /** The venue is live on another box. Only a preparation box keeps it. */
  wentLive?: true;
}
export interface CloudInstallationStatus {
  weekly?: true;
  state: "pending" | "active" | "unavailable" | "revoked";
  emergencyChartUnconfirmed?: true;
  replaced?: true;
  wentLive?: true;
  demoExpired?: true;
  revision: number;
  lastContactAt: string | null;
  leaseExpiresAt: string | null;
  services: Omit<ServiceView, "configuration">[];
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const oneOf = (allowed: readonly string[], v: unknown) =>
  typeof v === "string" && allowed.includes(v);
const date = (v: unknown) =>
  v === null || (typeof v === "string" && Number.isFinite(Date.parse(v)));
export class CloudAccessRefused extends AppError<"cloud.unavailable"> {
  constructor() {
    super("cloud.unavailable", {});
  }
}

function unavailable(): never {
  throw new AppError("cloud.unavailable", {});
}
function readView(value: unknown, state: CloudInstallationCredentials): View {
  const r = state.view?.registration;
  if (
    !r ||
    !object(value) ||
    Object.entries(r).some(([key, v]) => value[key] !== v) ||
    value.environment !== state.environment ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 0 ||
    Number(value.revision) < (state.lifecycle?.view?.revision ?? 0) ||
    !date(value.revokedAt) ||
    !date(value.lastContactAt) ||
    !date(value.leaseExpiresAt) ||
    !Array.isArray(value.services) ||
    (value.services.length !== 3 && value.services.length !== 4)
  )
    unavailable();
  const demoExpiresAt =
    value.demoExpiresAt === undefined ? state.lifecycle?.view?.demoExpiresAt : value.demoExpiresAt;
  if (
    demoExpiresAt !== undefined &&
    (state.environment !== "test" ||
      typeof demoExpiresAt !== "string" ||
      !Number.isFinite(Date.parse(demoExpiresAt)) ||
      new Date(demoExpiresAt).toISOString() !== demoExpiresAt)
  )
    unavailable();
  const services: ServiceView[] = [];
  for (const s of value.services) {
    if (
      !object(s) ||
      !oneOf(SERVICES, s.service) ||
      services.some((v) => v.service === s.service) ||
      !oneOf(["unconfigured", "provisioning", "ready", "failed"], s.state) ||
      !oneOf(["unknown", "healthy", "degraded", "failed"], s.health) ||
      (s.failure !== null &&
        !oneOf(
          ["unavailable", "authentication", "configuration", "storage", "capacity"],
          s.failure,
        )) ||
      !date(s.observedAt) ||
      !object(s.configuration) ||
      JSON.stringify(s.configuration).length > 4096
    )
      unavailable();
    services.push({
      service: s.service as Service,
      state: s.state as ServiceView["state"],
      health: s.health as CloudObservation["health"],
      failure: s.failure as CloudObservation["failure"],
      configuration: s.configuration,
      observedAt: s.observedAt as string | null,
    });
  }
  if (!ORIGINAL_SERVICES.every((name) => services.some((s) => s.service === name))) unavailable();
  return {
    ...r,
    environment: state.environment,
    revision: value.revision as number,
    revokedAt: value.revokedAt as string | null,
    lastContactAt: value.lastContactAt as string | null,
    leaseExpiresAt: value.leaseExpiresAt as string | null,
    ...(demoExpiresAt !== undefined ? { demoExpiresAt } : {}),
    services,
  };
}
export { readView as readCloudInstallationView };

/** The pinned HTTPS origin authenticates this control response. It is not a gateway signature verifier. */
function readLease(value: unknown, state: CloudInstallationCredentials): Envelope {
  if (
    !object(value) ||
    Object.keys(value).sort().join(",") !== "payload,signature" ||
    typeof value.payload !== "string" ||
    value.payload.length > 4096 ||
    typeof value.signature !== "string" ||
    !/^[A-Za-z0-9_-]{86}$/.test(value.signature)
  )
    unavailable();
  const bytes = Buffer.from(value.payload, "base64url");
  if (bytes.toString("base64url") !== value.payload) unavailable();
  const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    r = state.view?.registration;
  if (
    !Array.isArray(v) ||
    v.length !== 11 ||
    v[0] !== "waitron-cloud-access-v1" ||
    v[1] !== state.origin ||
    typeof v[2] !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/.test(v[2]) ||
    !uuid(v[3]) ||
    v[4] !== r?.installationId ||
    v[5] !== r?.venueId ||
    v[6] !== state.environment ||
    v[7] !== state.publicKey ||
    !Number.isSafeInteger(v[8]) ||
    v[8] < 0 ||
    !Number.isSafeInteger(v[9]) ||
    v[9] <= v[8] ||
    v[9] - v[8] > 3600000 ||
    v[10] !== "control" ||
    !Buffer.from(JSON.stringify(v)).equals(bytes)
  )
    unavailable();
  return { payload: value.payload, signature: value.signature };
}
export function leaseExpiry(lease?: Envelope): number {
  return lease
    ? (JSON.parse(Buffer.from(lease.payload, "base64url").toString()) as number[])[9]!
    : 0;
}
/** A lease a call outside this client may use as it is: more than ten minutes left, nothing pending. */
export function hasLiveLease(state: CloudInstallationCredentials, now = Date.now()): boolean {
  const c = state.lifecycle;
  return !!c && !c.revoked && !c.pending && !!c.lease && leaseExpiry(c.lease) > now + 600000;
}
export function readCloudInstallation(
  value: unknown,
  state: CloudInstallationCredentials,
): CloudInstallationState {
  if (
    !object(value) ||
    typeof value.unavailable !== "boolean" ||
    typeof value.revoked !== "boolean" ||
    !state.view?.registration
  )
    unavailable();
  const result: CloudInstallationState = { unavailable: value.unavailable, revoked: value.revoked };
  if (result.revoked && value.emergencyChartUnconfirmed === true)
    result.emergencyChartUnconfirmed = true;
  if (result.revoked && state.environment === "production" && value.replaced === true)
    result.replaced = true;
  if (result.revoked && state.environment === "test" && value.wentLive === true)
    result.wentLive = true;
  if (value.tunnelConflict !== undefined) {
    if (value.tunnelConflict !== true) unavailable();
    result.tunnelConflict = true;
  }
  if (value.tunnelPlanRequired === true) result.tunnelPlanRequired = true;
  if (value.view !== undefined) result.view = readView(value.view, state);
  if (value.lease !== undefined) result.lease = readLease(value.lease, state);
  if (value.pending !== undefined) {
    const p = value.pending;
    if (
      !object(p) ||
      !oneOf(["renew", "configuration", "report", "revoke"], p.action) ||
      !uuid(p.operationId) ||
      typeof p.lease !== "string" ||
      p.lease.length > 4096 ||
      typeof p.body !== "string" ||
      p.body.length > 4096
    )
      unavailable();
    result.pending = {
      action: p.action as Action,
      operationId: p.operationId as string,
      lease: p.lease,
      body: p.body,
    };
  }
  return result;
}
function demoExpired(view?: View): boolean {
  return view?.demoExpiresAt !== undefined && Date.parse(view.demoExpiresAt) <= Date.now();
}
export function projectCloudInstallation(
  state: CloudInstallationCredentials,
): CloudInstallationStatus | undefined {
  if (!state.view?.registration) return;
  const c = state.lifecycle,
    v = c?.view;
  const expired = demoExpired(v);
  return {
    state:
      c?.revoked || expired
        ? "revoked"
        : c?.unavailable
          ? "unavailable"
          : !v
            ? "pending"
            : leaseExpiry(c?.lease) <= Date.now()
              ? "unavailable"
              : "active",
    ...(c?.revoked && c.emergencyChartUnconfirmed ? { emergencyChartUnconfirmed: true } : {}),
    ...(c?.replaced ? { replaced: true } : {}),
    ...(c?.wentLive ? { wentLive: true } : {}),
    ...(expired ? { demoExpired: true } : {}),
    revision: v?.revision ?? 0,
    lastContactAt: v?.lastContactAt ?? null,
    leaseExpiresAt: v?.leaseExpiresAt ?? null,
    ...(v?.services.some(
      (s) =>
        s.service === "retained_snapshots" &&
        s.state !== "unconfigured" &&
        s.configuration.schedule === "weekly",
    )
      ? { weekly: true }
      : {}),
    services: (v?.services ?? []).map((s) => ({
      service: s.service,
      state: s.state,
      health: s.observedAt && Date.parse(s.observedAt) > Date.now() - 300000 ? s.health : "unknown",
      failure: s.observedAt && Date.parse(s.observedAt) > Date.now() - 300000 ? s.failure : null,
      observedAt: s.observedAt,
    })),
  };
}
interface InstallationRequestBinding {
  origin: string;
  view?: { registration?: { installationId: string } };
}
export function machinePayload(
  state: InstallationRequestBinding,
  pending: { action: string; operationId: string; lease: string; body: string },
  now = Date.now(),
): Buffer {
  return encodeMachine({
    origin: state.origin,
    action: pending.action,
    installationId: state.view?.registration?.installationId,
    operationId: pending.operationId,
    issuedAt: now,
    lease: pending.lease,
    body: pending.body,
  });
}
export async function postCloudInstallation(
  state: InstallationRequestBinding & { privateKey: string },
  path: string,
  pending: { action: string; operationId: string; lease: string; body: string },
  signal?: AbortSignal,
  timeoutMs = 8000,
): Promise<Response> {
  const bytes = machinePayload(state, pending);
  const timeout = AbortSignal.timeout(timeoutMs);
  return fetch(`${state.origin}/api/installations/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      payload: bytes.toString("base64url"),
      signature: signCloudPayload(bytes, state.privateKey),
    }),
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}
export async function readInstallationReply(response: Response): Promise<unknown> {
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(await readCloudResponseBytes(response, 65536)),
  );
}
/** False once access was turned on and later off: the boxes do not tell each other that it is off. */
export function canHandOver(state: CloudInstallationCredentials): boolean {
  const c = state.lifecycle;
  const remote = c?.view?.services.find((s) => s.service === "remote_access");
  return (
    !!state.view?.registration &&
    !c?.revoked &&
    c?.pending?.action !== "revoke" &&
    (remoteAccessEnabledFor(state) || remote?.state === "unconfigured")
  );
}
export async function renewCloudHandover(
  credentials: Pick<
    CloudInstallationCredentials,
    "origin" | "environment" | "privateKey" | "publicKey"
  >,
  binding: Pick<CloudRegistration, "installationId" | "venueId">,
  signal: AbortSignal,
) {
  try {
    const reply = await postCloudInstallation(
      {
        ...credentials,
        view: { registration: binding },
      },
      "renew",
      pendingRequest("renew"),
      signal,
    );
    if (!reply.ok) {
      await reply.body?.cancel();
      unavailable();
    }
    const value = await readInstallationReply(reply);
    if (!object(value) || !uuid(value.organisationId) || !uuid(value.legalBusinessId))
      unavailable();
    const registration = {
      ...binding,
      organisationId: value.organisationId as string,
      legalBusinessId: value.legalBusinessId as string,
    };
    const state = { ...credentials, view: { registration } };
    const view = readView(value, state),
      lease = readLease(value.lease, state);
    if (
      view.revokedAt !== null ||
      leaseExpiry(lease) <= Date.now() ||
      leaseExpiry(lease) !== Date.parse(view.leaseExpiresAt ?? "")
    )
      unavailable();
    return { registration, lifecycle: { view, lease, unavailable: false, revoked: false } };
  } catch (error) {
    if (error instanceof AppError) throw error;
    unavailable();
  }
}
export function pendingRequest(action: Action, lease?: Envelope, body = "{}"): Pending {
  return {
    action,
    operationId: randomUUID(),
    lease: action === "renew" || action === "revoke" ? "" : JSON.stringify(lease),
    body,
  };
}
export function markRevoked(c: CloudInstallationState): void {
  c.revoked = true;
  c.unavailable = false;
  delete c.pending;
  delete c.lease;
}
/** The body of a renewal: it names the saved spare only while that spare may take over. */
async function renewalBody(
  state: CloudInstallationCredentials,
  validateEmergencySpare: CloudConnectionOptions["validateEmergencySpare"],
): Promise<string> {
  const { emergencySpare } = state;
  if (!emergencySpare || !validateEmergencySpare || !canHandOver(state)) return "{}";
  const p = pendingRequest("renew", undefined, encodeEmergencySpareRenewal(emergencySpare));
  const spare = (() => {
    try {
      return readEmergencySpareRenewal({
        ...p,
        action: "renew",
        origin: state.origin,
        installationId: state.view!.registration!.installationId,
        issuedAt: Date.now(),
      });
    } catch {
      return undefined;
    }
  })();
  return spare && (await validateEmergencySpare(spare)) ? p.body : "{}";
}
function namedSpareRefused(
  { action, body }: { action: string; body: string },
  response: Response,
  value: unknown,
): boolean {
  return (
    action === "renew" &&
    body !== "{}" &&
    response.status === 401 &&
    object(value) &&
    value.error === "invalid_proof"
  );
}
export function installationClient<T extends CloudInstallationCredentials>(
  state: T,
  save: (state: T) => Promise<void>,
  callbacks?: Pick<
    CloudConnectionOptions,
    | "managementOrigin"
    | "onReplacementChart"
    | "onEmergencyChart"
    | "validateEmergencySpare"
    | "onEmergencySpareRefused"
  >,
  applyConfiguration?: (state: T, reply: unknown) => void,
) {
  const { onEmergencyChart, validateEmergencySpare, onEmergencySpareRefused } = callbacks ?? {};
  const c = (state.lifecycle ??= { unavailable: false, revoked: false });
  async function currentRenewalBody() {
    const body = await renewalBody(state, validateEmergencySpare);
    // Kept while access is off, so that turning it on can name the spare at once.
    if (body === "{}" && canHandOver(state)) delete state.emergencySpare;
    return body;
  }
  async function exchange(
    signal?: AbortSignal,
    p: (Omit<Pending, "action"> & { action: Action | "tunnel-provision" }) | undefined = c.pending,
  ): Promise<void> {
    if (demoExpired(c.view)) {
      if (!c.revoked) {
        markRevoked(c);
        await save(state);
      }
      return;
    }
    if (!p) return;
    if (p.action === "renew" && p.body !== "{}") {
      const body = await currentRenewalBody();
      if (body !== p.body) {
        await prepare("renew", body);
        p = c.pending!;
      }
    }
    let checkingReplacement = false;
    if (p.action === "tunnel-provision") delete c.tunnelPlanRequired;
    try {
      const response = await postCloudInstallation(state, p.action, p, signal);
      const value = await readInstallationReply(response);
      if (!response.ok) {
        if (namedSpareRefused(p, response, value)) {
          onEmergencySpareRefused?.();
          await prepare("renew", "{}");
          return exchange(signal);
        }
        if (
          p.action === "tunnel-provision" &&
          response.status === 409 &&
          object(value) &&
          value.error === "placement_conflict"
        ) {
          c.tunnelConflict = true;
          throw new AppError("cloud.tunnel_conflict", {});
        }
        if (response.status === 403 && object(value) && p.action === "tunnel-provision") {
          if (value.error === "remote_plan_required") {
            c.tunnelPlanRequired = true;
            throw new AppError("cloud.tunnel_plan_required", {});
          }
          if (value.error === "permission_denied") throw new AppError("cloud.tunnel_refused", {});
        }
        if (response.status === 403 && object(value) && value.error === "revoked") {
          if (p.action === "tunnel-provision") {
            // Only a lifecycle answer says whether another box took this one's place.
            if (state.environment === "production") delete c.lease;
            else {
              await askWhetherEnded(signal);
              if (c.revoked) return;
            }
            unavailable();
          }
          if (state.environment === "production" && "replacementChart" in value) {
            checkingReplacement = true;
            await callbacks?.onReplacementChart?.(value.replacementChart, state);
            checkingReplacement = false;
          }
          if (onEmergencyChart && "emergencyChart" in value) {
            // The retired lease is unusable while a failed local write awaits a retry.
            delete c.lease;
            if (!(await onEmergencyChart(value.emergencyChart))) c.emergencyChartUnconfirmed = true;
          }
          if (state.environment === "production" && value.wentLive === true) c.replaced = true;
          if (state.environment === "test" && value.wentLive === true) c.wentLive = true;
          markRevoked(c);
          await save(state);
          return;
        }
        if (
          (p.action === "configuration" ||
            p.action === "report" ||
            p.action === "tunnel-provision") &&
          object(value) &&
          ((response.status === 401 && value.error === "invalid_proof") ||
            (response.status === 400 && value.error === "conflict"))
        ) {
          delete c.pending;
          delete c.lease;
        }
        if (response.status === 401 || response.status === 403) throw new CloudAccessRefused();
        unavailable();
      }
      const view = readView(value, state),
        lease =
          p.action === "renew"
            ? readLease((value as Record<string, unknown>).lease, state)
            : undefined;
      if (lease && leaseExpiry(lease) !== Date.parse(view.leaseExpiresAt ?? "")) unavailable();
      // Only a version-2 `configuration` reply carries the fourth entry; keep it across the others.
      const kept = c.view?.services.find((s) => s.service === "content_translation");
      if (
        p.action !== "configuration" &&
        kept &&
        !view.services.some((s) => s.service === "content_translation")
      )
        view.services.push(kept);
      c.view = view;
      if (lease) c.lease = lease;
      c.revoked = view.revokedAt !== null;
      c.unavailable = false;
      delete c.pending;
      if (c.revoked) delete c.lease;
      if (p.action === "configuration") applyConfiguration?.(state, value);
      await save(state);
    } catch (error) {
      if (checkingReplacement) throw error;
      if (p.action !== "tunnel-provision") c.unavailable = true;
      await save(state);
      if (error instanceof AppError) throw error;
      throw new AppError("cloud.unavailable", {});
    }
  }
  async function prepare(action: Action, body?: string) {
    c.pending = pendingRequest(
      action,
      c.lease,
      body ??
        (action === "renew"
          ? await currentRenewalBody()
          : action === "configuration"
            ? configurationBody(callbacks?.managementOrigin)
            : undefined),
    );
    await save(state);
  }
  /** After another call's plain `revoked`: only a lifecycle answer confirms that access ended, says
   * that the venue went live or returns the chart. A waiting request gets that answer too. */
  async function askWhetherEnded(signal?: AbortSignal) {
    if (!c.pending) {
      delete c.lease;
      await prepare("renew");
    }
    await exchange(signal);
  }
  return {
    askWhetherEnded,
    async unplacedTunnelKey(
      directory: string,
      authorize?: () => Promise<void>,
      signal?: AbortSignal,
    ) {
      const saved = await readTunnelPublicKey(directory);
      const remote = c.view?.services.find((s) => s.service === "remote_access");
      if (saved !== undefined && saved === remote?.configuration.peerPublicKey) return;
      if (!authorize) return saved;
      await authorize();
      if (!c.tunnelConflict) return saved;
      const fresh = await freshHandoverTunnelKey(directory, signal ?? AbortSignal.timeout(8000));
      if (fresh === undefined) throw new AppError("cloud.tunnel_conflict", {});
      // The wait for the key can outlast the person's rights or this box's primary role.
      await authorize();
      delete c.tunnelConflict;
      return fresh;
    },
    /** After Cloud refused the box's key. A key Cloud holds may carry a menu address that works. */
    async replaceUnheldTunnelKey(directory: string, signal: AbortSignal) {
      await this.refresh(signal);
      const remote = c.view?.services.find((s) => s.service === "remote_access");
      // Without the plan, Cloud shows no key even where it holds one.
      if (c.revoked || c.tunnelPlanRequired || remote?.configuration.peerPublicKey) return;
      if (!(await freshHandoverTunnelKey(directory, signal))) return;
      delete c.tunnelConflict;
      await save(state);
    },
    async provisionTunnel(peerPublicKey: string, signal?: AbortSignal) {
      if (c.tunnelConflict) {
        throw new AppError("cloud.tunnel_conflict", {});
      }
      // The saved container key makes a lost reply retryable with a fresh proof, without a new intent record.
      await exchange(signal, {
        action: "tunnel-provision",
        operationId: randomUUID(),
        lease: JSON.stringify(c.lease),
        body: JSON.stringify({ peerPublicKey }),
      });
      const remote = c.view?.services.find((s) => s.service === "remote_access");
      if (
        remote &&
        remoteAccessListed(state) &&
        placedForAnotherKey(remote.configuration, peerPublicKey)
      )
        throw new AppError("cloud.tunnel_unavailable", {});
    },
    async refresh(signal?: AbortSignal) {
      if (c.revoked) return;
      if (c.pending) await exchange(signal);
      if (c.revoked) return;
      const needsRenew = leaseExpiry(c.lease) <= Date.now() + 600000;
      await prepare(needsRenew ? "renew" : "configuration");
      await exchange(signal);
      if (
        needsRenew &&
        !c.revoked &&
        !c.view?.services.some((s) => s.service === "content_translation")
      ) {
        await prepare("configuration");
        await exchange(signal);
      }
    },
    async ensureLease(signal?: AbortSignal) {
      if (c.pending) await exchange(signal);
      if (!c.revoked && (!c.lease || leaseExpiry(c.lease) <= Date.now() + 600000)) {
        await prepare("renew");
        await exchange(signal);
      }
      if (c.revoked || !c.lease) throw new AppError("cloud.not_configured", {});
    },
    async revoke(authorize: () => Promise<void>, signal?: AbortSignal) {
      if (c.revoked) return;
      await authorize();
      // Stopping access supersedes earlier work; persist that intent even while Cloud is offline.
      if (c.pending?.action !== "revoke") await prepare("revoke");
      await exchange(signal);
    },
    async report(services: CloudObservation[], observedAt = Date.now(), signal?: AbortSignal) {
      if (c.revoked) return;
      if (c.pending) await exchange(signal);
      if (c.revoked) return;
      if (!c.lease || leaseExpiry(c.lease) <= Date.now() + 600000) {
        await prepare("renew");
        await exchange(signal);
      }
      if (c.revoked) return;
      await prepare(
        "report",
        JSON.stringify({
          revision: c.view?.revision ?? 0,
          observedAt,
          services: services.map((s) => ({
            service: s.service,
            health: s.health,
            failure: s.failure,
          })),
        }),
      );
      await exchange(signal);
    },
  };
}

type ReadConnection = () => Promise<CloudInstallationCredentials | undefined>;

async function checkCurrent(read: ReadConnection, state: CloudInstallationCredentials) {
  const current = await read();
  if (
    !current ||
    current.lifecycle?.revoked ||
    current.publicKey !== state.publicKey ||
    current.view?.registration?.installationId !== state.view?.registration?.installationId
  )
    throw new AppError("cloud.binding_conflict", {});
}

export function checkedCloudOptions(
  input: CloudConnectionOptions,
  read: ReadConnection,
): CloudConnectionOptions {
  return {
    ...input,
    async onReplacementChart(chart, state) {
      await checkCurrent(read, state);
      await input.onReplacementChart?.(chart, state);
    },
  };
}

/** The saved refusal may lack its reason. A probe must never install a lease. */
export async function checkPracticeStop(
  state: SavedCloudState | CloudSignInState | undefined,
  save: (state: SavedCloudState) => Promise<void>,
) {
  if (
    state?.version !== 2 ||
    state.environment !== "test" ||
    !state.lifecycle?.revoked ||
    state.lifecycle.wentLive
  )
    return state;
  if (!state.view?.registration) unavailable();
  const reply = await postCloudInstallation(state, "renew", pendingRequest("renew")).catch(
    unavailable,
  );
  const value = await readInstallationReply(reply).catch(unavailable);
  if (reply.status !== 403 || !object(value) || value.error !== "revoked") unavailable();
  if (value.wentLive !== undefined) {
    if (value.wentLive !== true) unavailable();
    state.lifecycle.wentLive = true;
    await save(state);
  }
  return state;
}

// The regular worker owns the saved lease and pending operation. A startup probe writes neither.
export async function startupReplacement(
  read: ReadConnection,
  signal: AbortSignal,
  environment: "test" | "production",
  wentLive?: () => void,
  validateEmergencySpare?: CloudConnectionOptions["validateEmergencySpare"],
) {
  const state = await read().catch((error: unknown) => {
    if (error instanceof AppError && error.code === "cloud.state_invalid") return undefined;
    throw error;
  });
  if (state?.environment !== environment || !state.view?.registration || state.lifecycle?.revoked)
    return;
  const ask = async (body: string) => {
    const request = pendingRequest("renew", undefined, body);
    const reply = await postCloudInstallation(state, "renew", request, signal);
    if (reply.status === 408 || reply.status === 429 || reply.status >= 500) unavailable();
    const value = await readInstallationReply(reply);
    return { reply, value, spareRefused: namedSpareRefused(request, reply, value) };
  };
  let answer = await ask(await renewalBody(state, validateEmergencySpare));
  if (answer.spareRefused) answer = await ask("{}");
  const { reply, value } = answer;
  if (reply.status === 403 && object(value) && value.error === "revoked") {
    await checkCurrent(read, state);
    if (environment === "test" && value.wentLive === true) wentLive?.();
    return value.replacementChart ?? value.emergencyChart;
  }
}
