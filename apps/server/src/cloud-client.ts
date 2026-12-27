import { captureConflict, streamConfigurator } from "./cloud-stream.js";
import { cloudHandoverConnection } from "./cloud-handover-connection.js";
import {
  readCloudSignInAttempt,
  readHeldSetupAdmin,
  type CloudSignInState,
} from "./cloud-sign-in.js";
import { rememberPaidEmailConfiguration } from "./cloud-email.js";
import type { BillingRefusal } from "./cloud-billing.js";
import { createCloudClientServices } from "./cloud-client-services.js";
import { createCloudClientSignIn } from "./cloud-client-sign-in.js";
import { readCloudResponseBytes, signCloudPayload } from "./cloud-signed-request.js";
import { mkdirDurable, writeFileDurable } from "@waitron/provisioning";
import { CLOUD_DIR, CLOUD_CONNECTION_FILE } from "@waitron/store";
import { isCloudDemo, projectCloudConnection } from "./cloud-connection-status.js";
import { leaveEndedPairing, newPairing, pairingBytes, resumeGoLive } from "./cloud-pairing.js";
import {
  reserveCloudCapture,
  publishCloudCapture,
  type CloudCaptureMetadata,
} from "./cloud-backup.js";
import {
  checkedCloudOptions,
  startupReplacement,
  installationClient,
  pendingRequest,
  readCloudInstallation,
  type CloudInstallationStatus,
  type CloudObservation,
} from "./cloud-installation.js";
import {
  fetchEmergencyDisplay,
  instant,
  validEmergencyAddress,
  type EmergencyDisplay,
} from "./cloud-emergency.js";
import { createPrivateKey, createPublicKey, randomInt, randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { removeFileDurable } from "./fs-atomic.js";
import { join, resolve } from "node:path";
import { AppError } from "@waitron/shared";
import {
  freshHandoverTunnelKey,
  remoteAccessEnabledFor,
  writeTunnelConfiguration,
} from "./cloud-tunnel.js";
import "./errors.js";
import type {
  CloudPairingView,
  SavedCloudState,
  CloudConnectionOptions,
  SavedEmergencyHints,
  CloudRegistration,
} from "./cloud-client-types.js";
import { customerMenuAdmitted, projectCustomerMenuCloudStatus } from "./cloud-customer-menu.js";
export { loadCloudOrigin, loadCloudSignInCallback } from "./cloud-origin.js";

export interface CloudConnectionStatus extends Partial<Omit<CloudPairingView, "state">> {
  outsideDashboardEnabled?: boolean;
  outsideDashboardAddressAssigned?: boolean;
  outsideDashboardHostname?: string;
  remoteAccessEnabled?: boolean;
  sameTabSignIn?: true;
  demo?: true;
  configured?: false;
  remoteAccessPlanRequired?: true;
  /** This connection takes over from the preparation box, and waits only for its last press. */
  replacesPreparation?: true;
  state: "not_connected" | "awaiting_cloud" | "awaiting_local" | "complete";
  code: string;
  installation?: CloudInstallationStatus;
  openCloudUrl?: string;
  signupUrl?: string;
  accountUrl?: string;
}
export interface CloudChoice {
  requestId: string;
  organisationId: string;
  legalBusinessId: string;
}
const uuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const name = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 200;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function readView(value: unknown, state: SavedCloudState): CloudPairingView {
  if (
    !record(value) ||
    value.requestId !== state.requestId ||
    (value.venueId !== "" && value.venueId !== state.venueId) ||
    value.venueId !== (state.view?.venueId ?? state.venueId) ||
    value.environment !== state.environment ||
    typeof value.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    typeof value.state !== "string" ||
    !["awaiting_cloud", "awaiting_local", "complete"].includes(value.state)
  )
    throw new AppError("cloud.unavailable", {});
  const view: CloudPairingView = {
    requestId: state.requestId,
    venueId: value.venueId as string,
    environment: state.environment,
    expiresAt: value.expiresAt,
    state: value.state as CloudPairingView["state"],
  };
  if (view.state === "awaiting_cloud") {
    if (!state.goLive && value.refusal === "venue_in_other_business") view.refusal = value.refusal;
  } else {
    if (
      !uuid(value.organisationId) ||
      !uuid(value.legalBusinessId) ||
      (!state.signedIn && (!name(value.organisationName) || !name(value.legalBusinessName)))
    )
      throw new AppError("cloud.unavailable", {});
    Object.assign(view, {
      organisationId: value.organisationId,
      legalBusinessId: value.legalBusinessId,
      ...(name(value.organisationName) ? { organisationName: value.organisationName } : {}),
      ...(name(value.legalBusinessName) ? { legalBusinessName: value.legalBusinessName } : {}),
    });
  }
  if (view.state === "complete") {
    const r = value.registration;
    if (
      !record(r) ||
      !uuid(r.venueId) ||
      (state.venueId !== "" && r.venueId !== state.venueId) ||
      !uuid(r.installationId) ||
      r.organisationId !== view.organisationId ||
      r.legalBusinessId !== view.legalBusinessId
    )
      throw new AppError("cloud.unavailable", {});
    view.registration = {
      venueId: r.venueId,
      installationId: r.installationId,
      organisationId: r.organisationId as string,
      legalBusinessId: r.legalBusinessId as string,
    };
  }
  if (
    state.view?.organisationId &&
    (view.organisationId !== state.view.organisationId ||
      view.legalBusinessId !== state.view.legalBusinessId)
  )
    throw new AppError("cloud.unavailable", {});
  if (
    state.view?.registration &&
    JSON.stringify(view.registration) !== JSON.stringify(state.view.registration)
  )
    throw new AppError("cloud.unavailable", {});
  return view;
}
export async function readPrivateCloudState(path: string): Promise<unknown> {
  const info = await lstat(path);
  if (!info.isFile() || info.size > 65536 || (info.mode & 0o077) !== 0)
    throw new AppError("cloud.state_invalid", {});
  return JSON.parse(await readFile(path, "utf8"));
}

// Start again owns the venue folder and clears the setup draft before deleting the attempt.
export async function discardHeldSetupAdmin(stateDir: string): Promise<void> {
  const path = join(stateDir, CLOUD_CONNECTION_FILE);
  const state = await readPrivateCloudState(path).catch(() => undefined);
  if (!record(state) || state.version !== 4 || !Object.hasOwn(state, "setupAdmin")) return;
  delete state.setupAdmin;
  await writeFileDurable(path, JSON.stringify(state), 0o600);
}

const connectionTurns = new Map<string | symbol, Promise<void>>();

/** One server process owns a node state directory. */
export function createCloudConnection(input: CloudConnectionOptions) {
  const options = checkedCloudOptions(input, read);
  const stream = streamConfigurator(run, captureState);
  const path = join(resolve(options.stateDir), CLOUD_CONNECTION_FILE);
  let heldEmergencyHints: SavedEmergencyHints | undefined;
  function readHints(state: SavedCloudState): SavedEmergencyHints | undefined {
    const value = state.emergencyHints;
    const registration = registrationOf(state);
    if (!registration || !record(value)) return undefined;
    if (
      Object.keys(value).length !== 5 ||
      value.registration !== registration ||
      typeof value.staffOrigin !== "string" ||
      value.staffOrigin.length > 2048 ||
      typeof value.open !== "boolean" ||
      !instant(value.asOf) ||
      (value.open && value.address === null) ||
      (value.address !== null &&
        !validEmergencyAddress(value.address, options.origin, value.staffOrigin))
    )
      return undefined;
    try {
      const origin = new URL(value.staffOrigin);
      if (origin.origin !== value.staffOrigin || !["https:", "http:"].includes(origin.protocol))
        return undefined;
    } catch {
      return undefined;
    }
    return value as unknown as SavedEmergencyHints;
  }
  function cleanHints(state: SavedCloudState) {
    const hints = readHints(state);
    if (hints) state.emergencyHints = hints;
    else delete state.emergencyHints;
    return hints;
  }
  async function readState(): Promise<SavedCloudState | CloudSignInState | undefined> {
    try {
      const value = await readPrivateCloudState(path);
      if (record(value) && value.version === 1) {
        if (options.signIn?.setup) throw new Error();
        heldEmergencyHints = undefined;
        return undefined;
      }
      if (
        !record(value) ||
        value.origin !== options.origin ||
        typeof value.privateKey !== "string" ||
        typeof value.publicKey !== "string"
      )
        throw new Error();
      const key = createPrivateKey({
        key: Buffer.from(value.privateKey, "base64url"),
        format: "der",
        type: "pkcs8",
      });
      if (
        key.asymmetricKeyType !== "ed25519" ||
        createPublicKey(key).export({ format: "der", type: "spki" }).toString("base64url") !==
          value.publicKey
      )
        throw new Error();
      if (value.version === 4) {
        heldEmergencyHints = undefined;
        if (value.setupOnly === true && !options.signIn?.setup) return undefined;
        if (options.environment !== "test") throw new Error();
        if (value.setupOnly !== undefined && value.setupOnly !== true) throw new Error();
        if (value.remoteAccessEnabled !== undefined && value.remoteAccessEnabled !== false)
          throw new Error();
        const attempt = readCloudSignInAttempt(value.attempt);
        const setupAdmin = readHeldSetupAdmin(value.setupAdmin);
        return {
          version: 4,
          origin: options.origin,
          privateKey: value.privateKey,
          publicKey: value.publicKey,
          ...(value.setupOnly && { setupOnly: true }),
          ...(value.remoteAccessEnabled === false && { remoteAccessEnabled: false }),
          ...(attempt ? { attempt } : {}),
          ...(setupAdmin ? { setupAdmin } : {}),
        };
      }
      const venueId = await options.readVenueId();
      if (
        value.version !== 2 ||
        (value.venueId !== "" && !uuid(value.venueId)) ||
        (venueId !== null && value.venueId !== "" && value.venueId !== venueId) ||
        value.environment !== options.environment ||
        (value.demo !== undefined && (value.demo !== true || value.signedIn !== true)) ||
        (value.emailRelayEnabled !== undefined && typeof value.emailRelayEnabled !== "boolean") ||
        (value.paidEmailRelayEnabled !== undefined &&
          typeof value.paidEmailRelayEnabled !== "boolean") ||
        (value.remoteAccessEnabled !== undefined &&
          typeof value.remoteAccessEnabled !== "boolean") ||
        !uuid(value.requestId) ||
        (value.signedIn === true
          ? value.code !== "" || options.environment !== "test"
          : value.signedIn !== undefined ||
            typeof value.code !== "string" ||
            !/^\d{8}$/.test(value.code))
      )
        throw new Error();
      const state = value as unknown as SavedCloudState;
      if (state.view !== undefined) state.view = readView(state.view, state);
      if (state.venueId === "" && venueId !== null) state.venueId = venueId;
      if (state.lifecycle !== undefined)
        state.lifecycle = readCloudInstallation(state.lifecycle, state);
      if (!options.signIn?.setup && !state.goLive && venueId === null && state.venueId !== "") {
        heldEmergencyHints = undefined;
        return undefined;
      }
      heldEmergencyHints = cleanHints(state);
      return state;
    } catch (error) {
      heldEmergencyHints = undefined;
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
      throw new AppError("cloud.state_invalid", {});
    }
  }
  /** Read when a new key replaces the file: Connect again leaves the old one until then. */
  async function remoteAccessWasOff() {
    const old = await readPrivateCloudState(path).catch((error: unknown) => {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
      throw error;
    });
    return record(old) && old.version === 2 && old.remoteAccessEnabled === false;
  }
  async function read(): Promise<SavedCloudState | undefined> {
    const state = await readState();
    return state?.version === 2 ? state : undefined;
  }
  async function writeState(state: SavedCloudState | CloudSignInState | undefined) {
    if (!state) return removeFileDurable(path);
    await mkdirDurable(join(options.stateDir, CLOUD_DIR), 0o700);
    await writeFileDurable(path, JSON.stringify(state), 0o600);
  }
  async function save(state: SavedCloudState, optionalHints = false) {
    const venueId = state.view?.registration?.venueId;
    if (venueId) {
      const heldId = await options.readVenueId();
      if (heldId !== null && heldId !== venueId) throw new AppError("cloud.binding_conflict", {});
      if (state.goLive) {
        if (!options.preparation || !uuid(state.goLive.confirmedBy))
          throw new AppError("cloud.binding_conflict", {});
        if (heldId === null) await options.preparation.finish(venueId, state.goLive.confirmedBy);
      } else if (heldId === null) await options.recordVenueId(venueId);
      state.venueId = venueId;
    }
    if (
      state.lifecycle?.revoked ||
      state.lifecycle?.pending?.action === "revoke" ||
      !remoteAccessEnabledFor(state)
    )
      delete state.outsideDashboardNode;
    cleanHints(state);
    if (state.emergencyHints && Buffer.byteLength(JSON.stringify(state)) > 65536)
      delete state.emergencyHints;
    try {
      await writeState(state);
    } catch (error) {
      // Optional entrance hints must not turn a successful Cloud read into a storage failure.
      if (!optionalHints) throw error;
      input.onEmergencyHintsError?.(error);
      return;
    }
    if (stream.changed(state.view?.registration?.installationId)) input.onStreamReconnect?.();
    heldEmergencyHints = state.emergencyHints;
  }
  async function savePairing(state: SavedCloudState) {
    await save(state);
    await resumeGoLive(state, options, writeState, project);
  }
  const project = (state: SavedCloudState) => projectCloudConnection(state, options);
  async function exchange(
    state: SavedCloudState,
    action: "start" | "status" | "complete",
    choice?: CloudChoice,
  ): Promise<CloudPairingView> {
    const bytes = await pairingBytes(options, state, action, choice);
    return requestPairing(
      action,
      bytes,
      state.privateKey,
      (value) => readView(value, state),
      state.goLive !== undefined,
      true,
    );
  }
  async function requestPairing<T>(
    action: string,
    bytes: Buffer,
    privateKey: string,
    readReply: (value: unknown) => T,
    reportBindingConflict = false,
    byCode = false,
  ): Promise<T> {
    const signature = signCloudPayload(bytes, privateKey);
    try {
      const response = await fetch(`${options.origin}/api/pairing/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: bytes.toString("base64url"), signature }),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      const replyBytes = await readCloudResponseBytes(response, 16384);
      const value: unknown = JSON.parse(replyBytes.toString());
      if (!response.ok) {
        if (record(value)) {
          if (value.error === "pairing_unavailable")
            throw new AppError("cloud.request_unavailable", {});
          // When signing in, the same refusal concerns the account, not another box.
          if (byCode && value.error === "registration_conflict")
            throw new AppError("cloud.registration_conflict", {});
          if (
            reportBindingConflict &&
            (value.error === "business_match_ambiguous" ||
              value.error === "binding_conflict" ||
              value.error === "placement_conflict")
          )
            throw new AppError("cloud.binding_conflict", {});
        }
        throw new Error();
      }
      return readReply(value);
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("cloud.unavailable", {});
    }
  }
  async function run<T>(
    work: () => Promise<T>,
    wait = false,
    signal?: AbortSignal,
    key: string | symbol = path,
  ) {
    while (connectionTurns.has(key)) {
      if (!wait) throw new AppError("cloud.busy", {});
      signal?.throwIfAborted();
      const active = connectionTurns.get(key)!;
      if (signal) {
        let remove = () => {};
        try {
          await Promise.race([
            active,
            new Promise<never>((_resolve, reject) => {
              const abort = () => reject(signal.reason);
              signal.addEventListener("abort", abort, { once: true });
              remove = () => signal.removeEventListener("abort", abort);
            }),
          ]);
        } finally {
          remove();
        }
      } else await active;
    }
    signal?.throwIfAborted();
    let release = () => {};
    connectionTurns.set(
      key,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    try {
      return await work();
    } finally {
      connectionTurns.delete(key);
      release();
    }
  }
  async function captureState(signal?: AbortSignal) {
    const state = await read();
    if (!state?.view?.registration || isCloudDemo(state) || state.lifecycle?.revoked)
      throw captureConflict(state);
    await installationClient(state, save, options).refresh(signal);
    if (state.lifecycle?.revoked || isCloudDemo(state)) throw captureConflict(state);
    return state;
  }
  const registrationOf = (state: SavedCloudState | undefined) =>
    state?.view?.registration && !state.lifecycle?.revoked
      ? `${state.publicKey} ${state.view.registration.installationId}`
      : undefined;
  const services = createCloudClientServices({ options, run, read, save, registrationOf });
  const { leaseState, recordRefusal } = services;
  let emergencyRead:
    | {
        registration: string;
        staffOrigin: string;
        notBefore: number;
        outcome: Promise<EmergencyDisplay | null>;
      }
    | undefined;
  let emergencyFacts: { registration: string; display: EmergencyDisplay } | undefined;
  const { recoverSignIn, signInStatus, ...signIn } = createCloudClientSignIn({
    options,
    run,
    readState,
    remoteAccessWasOff,
    writeState,
    save,
    requestPairing,
  });
  const statusOf = async (state: SavedCloudState | CloudSignInState | undefined) =>
    state?.version === 2 ? project(state) : signInStatus(state);
  return {
    startupReplacement: (signal: AbortSignal) => startupReplacement(read, signal),
    async plannedHandoverSource() {
      const state = await read();
      const registration = state?.view?.registration;
      if (
        state?.environment !== "test" ||
        !registration ||
        state.lifecycle?.revoked ||
        !remoteAccessEnabledFor(state) ||
        state.lifecycle?.pending?.action === "revoke" ||
        registration.venueId !== state.venueId
      )
        return;
      return {
        origin: state.origin,
        venueId: registration.venueId,
        sourceInstallationId: registration.installationId,
        sign: (bytes: Uint8Array) => signCloudPayload(bytes, state.privateKey),
      };
    },
    ...cloudHandoverConnection({ options, readState, run, save }),
    prepareHandoverTunnel(signal: AbortSignal) {
      const { tunnelDir, environment } = options;
      if (environment !== "test" || !tunnelDir) return Promise.resolve(undefined);
      return run(async () => {
        if (await readState()) return;
        return freshHandoverTunnelKey(tunnelDir, signal);
      }).catch(() => undefined);
    },
    setupSignInAvailable: signIn.setupSignInAvailable,
    addressLookup: services.addressLookup,
    setupAddressLookup: signIn.setupAddressLookup,
    setupStaffEmailStatus: signIn.setupStaffEmailStatus,
    publishSetupSignIn: signIn.publishSetupSignIn,
    readSetupAdmin: signIn.readSetupAdmin,
    clearSetupAdmin: signIn.clearSetupAdmin,
    startSignIn: signIn.startSignIn,
    returnSignIn: signIn.returnSignIn,
    emailRelayEnabled: services.emailRelayEnabled,
    paidEmailRelayEnabled: services.paidEmailRelayEnabled,
    paidMailFailures: services.paidMailFailures,
    resumePaidMail: services.resumePaidMail,
    openPaidMailRetry: services.openPaidMailRetry,
    checkPaidMailRetry: services.checkPaidMailRetry,
    emailRelay: services.emailRelay,
    sendEmail: services.sendEmail,
    emergencyHints(staffOrigin: string): { address: string } | null {
      const hints = heldEmergencyHints;
      return hints?.staffOrigin === staffOrigin && hints.open && hints.address !== null
        ? { address: hints.address }
        : null;
    },
    async emergency(
      staffOrigin: string,
      signal?: AbortSignal,
    ): Promise<(EmergencyDisplay & { stale: boolean }) | null> {
      const registration = registrationOf(await read());
      if (emergencyFacts?.registration !== registration) emergencyFacts = undefined;
      if (!registration) throw new AppError("cloud.not_configured", {});
      const startedAt = Date.now();
      if (
        !emergencyRead ||
        emergencyRead.registration !== registration ||
        emergencyRead.staffOrigin !== staffOrigin ||
        startedAt >= emergencyRead.notBefore
      ) {
        let sentAt: number | undefined;
        const ask = async () => {
          const state = await leaseState();
          if (registrationOf(state) !== registration) throw new AppError("cloud.unavailable", {});
          sentAt = Date.now();
          const display = await fetchEmergencyDisplay(state, staffOrigin, {
            onRefusal: recordRefusal,
          });
          // Here, not in a caller, because every caller may have left before Cloud answers.
          if (display === null && emergencyRead === entry) {
            emergencyFacts = undefined;
            // A busy turn or a failed write leaves the saved entrance for the next read to remove.
            if (heldEmergencyHints)
              await run(async () => {
                const saved = await read();
                if (!saved?.emergencyHints || registrationOf(saved) !== registration) return;
                if (emergencyRead !== entry) return;
                delete saved.emergencyHints;
                await save(saved, true);
              }).catch(() => undefined);
          }
          return display;
        };
        const outcome = ask();
        const entry: NonNullable<typeof emergencyRead> = {
          registration,
          staffOrigin,
          notBefore: Infinity,
          outcome,
        };
        emergencyRead = entry;
        const settle = (error?: BillingRefusal) => {
          entry.notBefore = Math.max(
            (sentAt ?? startedAt) + 60000,
            error?.retryAfterMs ? Date.now() + Math.min(error.retryAfterMs, 3600000) : 0,
          );
        };
        outcome.then(() => settle(), settle);
      }
      const entry = emergencyRead;
      let display: EmergencyDisplay | null | undefined;
      let remove = () => {};
      try {
        display = await (signal
          ? Promise.race([
              entry.outcome,
              new Promise<never>((_resolve, reject) => {
                const abort = () => reject(new AppError("cloud.unavailable", {}));
                if (signal.aborted) abort();
                else signal.addEventListener("abort", abort, { once: true });
                remove = () => signal.removeEventListener("abort", abort);
              }),
            ])
          : entry.outcome);
      } catch (error) {
        if (signal?.aborted || !(error instanceof AppError) || error.code !== "cloud.unavailable")
          throw error;
      } finally {
        remove();
      }
      const current = registrationOf(await read());
      if (current !== registration) {
        emergencyFacts = undefined;
        throw new AppError(current ? "cloud.unavailable" : "cloud.not_configured", {});
      }
      if (display === null) return null;
      if (
        display &&
        heldEmergencyHints?.staffOrigin === staffOrigin &&
        display.asOf < heldEmergencyHints.asOf
      )
        display = undefined;
      if (
        display?.emergency.status === "ready" &&
        emergencyRead === entry &&
        (!emergencyFacts || display.asOf >= emergencyFacts.display.asOf)
      ) {
        emergencyFacts = { registration, display };
        const hints: SavedEmergencyHints = {
          registration,
          staffOrigin,
          address: display.emergency.address,
          open: display.emergency.open,
          asOf: display.asOf,
        };
        const changed = (previous: SavedEmergencyHints | undefined) =>
          !previous ||
          previous.registration !== registration ||
          previous.staffOrigin !== staffOrigin ||
          previous.address !== hints.address ||
          previous.open !== hints.open;
        if (changed(heldEmergencyHints)) {
          try {
            await run(
              async () => {
                const state = await read(),
                  current = registrationOf(state);
                if (!state || current !== registration)
                  throw new AppError(current ? "cloud.unavailable" : "cloud.not_configured", {});
                if (emergencyRead !== entry) return;
                if (changed(state.emergencyHints)) {
                  state.emergencyHints = hints;
                  await save(state, true);
                }
              },
              true,
              signal,
            );
          } catch (error) {
            if (signal?.aborted) throw new AppError("cloud.unavailable", {});
            throw error;
          }
        }
        return { ...display, stale: false };
      }
      if (emergencyFacts) return { ...emergencyFacts.display, stale: true };
      if (display) return { ...display, stale: false };
      throw new AppError("cloud.unavailable", {});
    },
    async setRemoteAccess(enabled: boolean, authorize: () => Promise<void>) {
      return services.runSwitch(enabled, async () => {
        const state = await read();
        if (
          !state?.view?.registration ||
          state.lifecycle?.revoked ||
          (enabled && state.lifecycle?.pending?.action === "revoke")
        )
          throw new AppError("cloud.not_configured", {});
        await authorize();
        state.remoteAccessEnabled = enabled;
        await save(state);
        try {
          await writeTunnelConfiguration(options.tunnelDir, state);
        } catch (error) {
          if (enabled) {
            state.remoteAccessEnabled = false;
            await save(state);
          }
          throw error;
        }
        return project(state);
      });
    },
    ownerRecoveryRead: services.ownerRecoveryRead,
    ownerRecoveryDecide: services.ownerRecoveryDecide,
    errorReportRegistration: services.errorReportRegistration,
    sendErrorReport: services.sendErrorReport,
    sendStaffReport: services.sendStaffReport,
    setOutsideDashboard: services.setOutsideDashboard,
    outsideHostname: services.outsideHostname,
    staffAdmitted: services.staffAdmitted,
    staffCertificate: services.staffCertificate,
    billing: services.billing,
    translation: services.translation,
    translationService: services.translationService,
    async importReplacement(input: {
      requestId: string;
      privateKey: string;
      publicKey: string;
      expiresAt: string;
      organisationName: string;
      legalBusinessName: string;
      registration: CloudRegistration;
      stopped: boolean;
    }) {
      return run(async () => {
        const existing = await readState();
        if (existing?.version === 4) throw new AppError("cloud.binding_conflict", {});
        if (existing) {
          if (
            existing.requestId !== input.requestId ||
            existing.privateKey !== input.privateKey ||
            existing.publicKey !== input.publicKey ||
            JSON.stringify(existing.view?.registration) !== JSON.stringify(input.registration)
          )
            throw new AppError("cloud.binding_conflict", {});
          const c = (existing.lifecycle ??= { unavailable: false, revoked: false });
          if (input.stopped && !c.revoked && c.pending?.action !== "revoke") {
            c.pending = pendingRequest("revoke");
            await save(existing);
          }
          return project(existing);
        }
        const state: SavedCloudState = {
          version: 2,
          origin: options.origin,
          venueId: (await options.readVenueId()) ?? "",
          environment: options.environment,
          requestId: input.requestId,
          code: "00000000",
          privateKey: input.privateKey,
          publicKey: input.publicKey,
          view: {
            requestId: input.requestId,
            venueId: (await options.readVenueId()) ?? "",
            environment: options.environment,
            expiresAt: input.expiresAt,
            state: "complete",
            organisationId: input.registration.organisationId,
            legalBusinessId: input.registration.legalBusinessId,
            organisationName: input.organisationName,
            legalBusinessName: input.legalBusinessName,
            registration: input.registration,
          },
          ...(input.stopped
            ? {
                lifecycle: {
                  unavailable: false,
                  revoked: false,
                  pending: pendingRequest("revoke"),
                },
              }
            : {}),
        };
        await save(state);
        return project(state);
      });
    },
    configureStream: stream.configureStream,
    async reserveCapture(id: string, signal?: AbortSignal) {
      return run(
        async () => reserveCloudCapture(await captureState(signal), id, signal),
        true,
        signal,
      );
    },
    async publishCapture(id: string, metadata: CloudCaptureMetadata, signal?: AbortSignal) {
      return run(
        async () => publishCloudCapture(await captureState(signal), id, metadata, signal),
        true,
        signal,
      );
    },
    async customerMenuAdmitted() {
      const state = await read();
      return customerMenuAdmitted(state, options.customerMenuTls?.());
    },
    async customerMenuStatus(purpose?: "table-codes" | { orderOrigin: string }) {
      const state = await read();
      if (
        purpose !== "table-codes" &&
        options.environment === "production" &&
        (!state || !remoteAccessEnabledFor(state))
      )
        return { status: "unavailable" } as const;
      return projectCustomerMenuCloudStatus(
        state,
        await statusOf(state),
        options.customerMenuTls?.(),
        typeof purpose === "object" ? purpose.orderOrigin : undefined,
      );
    },
    async status(): Promise<CloudConnectionStatus> {
      return statusOf(await readState());
    },
    async syncTunnel() {
      return run(async () => {
        let state: SavedCloudState | undefined;
        try {
          state = await read();
        } finally {
          await writeTunnelConfiguration(options.tunnelDir, state);
        }
      }, true);
    },
    /**
     * `signal`: the background refresh, which waits its turn; without one, a busy connection refuses
     * with `cloud.busy`. `authorize`: a person asked, so a tunnel key Cloud refused may be replaced
     * while it passes.
     */
    async refresh(
      signal?: AbortSignal,
      onTunnelError?: (error: unknown) => void,
      authorize?: () => Promise<void>,
    ) {
      const work = async () => {
        let state: SavedCloudState | undefined;
        try {
          const stored = await readState();
          if (stored?.version === 4) {
            const attempt = stored.attempt;
            if (
              attempt?.kind !== "setup" ||
              !attempt.publishedNodeId ||
              attempt.publishedNodeId !== options.signIn?.currentNodeId?.() ||
              Date.parse(attempt.expiresAt) <= Date.now()
            )
              return await signInStatus(stored);
            const authorize = async () => {
              signal?.throwIfAborted();
              if (attempt.publishedNodeId !== options.signIn?.currentNodeId?.())
                throw new AppError("cloud.not_primary", {});
            };
            await authorize();
            await recoverSignIn(stored, attempt, authorize);
            state = await read();
            return await statusOf(state);
          }
          state = stored;
          if (!state?.view?.registration) return await statusOf(state);
          const client = installationClient(state, save, options, rememberPaidEmailConfiguration);
          await client.refresh(signal);
          await resumeGoLive(state, options, writeState, project, true);
          if (options.tunnelDir && !state.lifecycle?.revoked && remoteAccessEnabledFor(state)) {
            const key = await client.unplacedTunnelKey(options.tunnelDir, authorize, signal);
            if (key === undefined) return project(state);
            await client.provisionTunnel(key, signal).catch((error: unknown) => {
              if (options.environment !== "production" || !onTunnelError || signal?.aborted)
                throw error;
              onTunnelError(error);
            });
          }
          return project(state);
        } finally {
          await writeTunnelConfiguration(options.tunnelDir, state);
        }
      };
      return run(work, signal !== undefined, signal);
    },
    async revoke(authorize: () => Promise<void>, signal?: AbortSignal) {
      return services.runSwitch(false, async () => {
        const state = await read();
        if (!state?.view?.registration) throw new AppError("cloud.binding_conflict", {});
        let localFailure: unknown;
        const authorizeStop = async () => {
          await authorize();
          try {
            await writeTunnelConfiguration(options.tunnelDir);
          } catch (error) {
            localFailure = error;
          }
        };
        if (state.lifecycle?.revoked) await authorizeStop();
        else await installationClient(state, save, options).revoke(authorizeStop, signal);
        state.emailRelayEnabled = false;
        state.paidEmailRelayEnabled = false;
        await save(state);
        if (localFailure) throw localFailure;
        return project(state);
      });
    },
    async report(services: CloudObservation[], observedAt = Date.now(), signal?: AbortSignal) {
      return run(async () => {
        const state = await read();
        if (!state?.view?.registration) throw new AppError("cloud.binding_conflict", {});
        await installationClient(state, save, options).report(services, observedAt, signal);
        return project(state);
      });
    },
    /** `reconnect` is Connect again; `refused` is the refused request its press warned about. */
    async start(restart = false, reconnect?: () => Promise<void>, refused?: string) {
      return run(async () => {
        const saved = await readState();
        if (!saved && options.signIn?.demo) throw new AppError("cloud.not_configured", {});
        if (saved?.version === 4) {
          if (await signIn.signInDue()) return signInStatus(saved);
          throw new AppError("cloud.binding_conflict", {});
        }
        let state = saved;
        if (reconnect && state) {
          if (isCloudDemo(state)) throw new AppError("cloud.binding_conflict", {});
          if (!(await leaveEndedPairing(options, state, exchange, savePairing, reconnect, refused)))
            return project(state);
          state = undefined;
        } else if (state?.view?.state === "complete") return project(state);
        if (state && restart) {
          try {
            const latest = await exchange(state, "status");
            if (latest.state === "complete") {
              state.view = latest;
              await savePairing(state);
              return project(state);
            }
            throw new AppError("cloud.binding_conflict", {});
          } catch (error) {
            if (!(error instanceof AppError) || error.code !== "cloud.request_unavailable")
              throw error;
          }
          if (await signIn.signInDue()) return signIn.resetSignIn();
          state = state.goLive
            ? await newPairing(options, false)
            : {
                ...state,
                venueId: (await options.readVenueId()) ?? "",
                requestId: randomUUID(),
                code: randomInt(0, 100000000).toString().padStart(8, "0"),
              };
          delete state.view;
          await save(state);
        }
        if (!state) {
          if (await signIn.signInDue()) return signIn.resetSignIn();
          state = await newPairing(options, await remoteAccessWasOff());
          await save(state);
        }
        state.view = await exchange(state, "start");
        await savePairing(state);
        return project(state);
      });
    },
    async check() {
      return run(async () => {
        const state = await readState();
        if (state?.version !== 2 || state.signedIn) return statusOf(state);
        state.view = await exchange(state, "status");
        await savePairing(state);
        return project(state);
      });
    },
    async complete(
      choice: CloudChoice,
      authorize: () => Promise<void>,
      confirmPreparation?: () => Promise<string>,
    ) {
      return run(async () => {
        const state = await read();
        if (!state) throw new AppError("cloud.request_not_found", {});
        if (
          choice.requestId !== state.requestId ||
          state.view?.organisationId !== choice.organisationId ||
          state.view?.legalBusinessId !== choice.legalBusinessId
        )
          throw new AppError("cloud.binding_conflict", {});
        const view = await exchange(state, "status");
        if (
          view.organisationId !== choice.organisationId ||
          view.legalBusinessId !== choice.legalBusinessId
        )
          throw new AppError("cloud.binding_conflict", {});
        // No SQLite transaction spans the network wait; recheck live local authority before signing.
        await authorize();
        if (state.goLive && view.state !== "complete") {
          if (!confirmPreparation || view.state !== "awaiting_local")
            throw new AppError("cloud.binding_conflict", {});
          state.goLive.confirmedBy = await confirmPreparation();
          await writeState(state);
        }
        state.view =
          state.goLive && view.state === "complete"
            ? view
            : await exchange(state, "complete", choice);
        await savePairing(state);
        return project(state);
      });
    },
  };
}
export type CloudConnection = ReturnType<typeof createCloudConnection>;

export function plannedHandoverSourceReader(
  config: { stateDir: string; environment: string },
  origin: string | undefined,
  venue: Pick<
    CloudConnectionOptions,
    "readVenueId" | "readVenueName" | "recordVenueId" | "forgetVenueId"
  >,
): CloudConnection["plannedHandoverSource"] | undefined {
  if (!origin || config.environment !== "preproduction") return;
  return createCloudConnection({
    ...venue,
    stateDir: config.stateDir,
    origin,
    environment: "test",
    onEmergencyChart: undefined,
  }).plannedHandoverSource;
}
